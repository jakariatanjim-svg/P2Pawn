// Your profile: the name, the picture and the banner behind it. Reached by
// tapping yourself at the top of the home screen; kept out of Settings so
// dressing up never sits beside the switches.
import { fill, h, setText } from '../ui/dom.ts';
import { button, header, section } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { saveSettings, settings } from '../app/store.ts';
import { AVATARS, avatarLabel, avatarUrl, BANNERS, bannerCss, type BannerDef } from '../app/avatars.ts';
import { icon } from '../ui/icons.ts';
import { nameField } from './peer-form.ts';

export function profileScreen(): Screen {
  const name = nameField();

  /** The card at the top: banner behind, picture and name over it. */
  const previewFace = h('span', { class: 'face profile-face' });
  const previewName = h('span', { class: 'profile-name' });
  const previewCard = h(
    'div',
    { class: 'profile-card' },
    h('div', { class: 'profile-who' }, previewFace, previewName),
  );

  const meFace = h('span', { class: 'face me-face' });
  const meName = h('span', { class: 'me-name' });
  const picks: Array<{ id: string; el: HTMLElement }> = [];
  const bannerPicks: Array<{ id: string; el: HTMLElement }> = [];

  function paintMe(): void {
    const url = avatarUrl(settings.avatar);
    fill(meFace, url ? h('img', { src: url, alt: '' }) : icon('user', 28));
    fill(previewFace, url ? h('img', { src: url, alt: '' }) : icon('user', 32));
    setText(meName, url ? avatarLabel(settings.avatar) : 'Plain icon');
    setText(previewName, settings.name.trim() || 'Player');
    previewCard.style.background = bannerCss(settings.banner);
    picks.forEach((pick) => pick.el.classList.toggle('sel', pick.id === settings.avatar));
    bannerPicks.forEach((pick) => pick.el.classList.toggle('sel', pick.id === settings.banner));
  }

  function tile(id: string, label: string): HTMLElement {
    const el = h(
      'button',
      {
        type: 'button',
        class: 'avatar-pick',
        title: label,
        'aria-label': label,
        onclick: () => {
          saveSettings({ avatar: id });
          paintMe();
          setDrop(false);
        },
      },
      id ? h('img', { src: avatarUrl(id), alt: label, loading: 'lazy' }) : icon('user', 28),
      h('span', { class: 'avatar-tile-name' }, label),
    );
    picks.push({ id, el });
    return el;
  }

  function bannerTile(def: BannerDef): HTMLElement {
    const el = h(
      'button',
      {
        type: 'button',
        class: 'banner-pick',
        title: def.label,
        'aria-label': def.label,
        ...(def.css ? { style: 'background:' + def.css } : {}),
        onclick: () => {
          saveSettings({ banner: def.id });
          paintMe();
        },
      },
      h('span', null, def.label),
    );
    bannerPicks.push({ id: def.id, el });
    return el;
  }

  const avatarPanel = h(
    'div',
    { class: 'avatar-drop' },
    h(
      'div',
      { class: 'avatar-grid' },
      tile('', 'Plain icon'),
      ...AVATARS.map((def) => tile(def.id, def.label)),
    ),
  );

  const dropBtn = button('Change', () => setDrop(!avatarPanel.classList.contains('open')), 'ghost', 'chev');
  dropBtn.classList.add('avatar-toggle');
  dropBtn.setAttribute('aria-expanded', 'false');

  function setDrop(open: boolean): void {
    avatarPanel.classList.toggle('open', open);
    dropBtn.classList.toggle('open', open);
    dropBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  paintMe();

  const meRow = h(
    'div',
    { class: 'me-row' },
    meFace,
    h('span', { class: 'me-who' }, meName, h('span', { class: 'muted' }, 'Profile picture')),
    dropBtn,
  );

  const bannerGrid = h('div', { class: 'banner-grid' }, BANNERS.map(bannerTile));

  const el = h(
    'div',
    { class: 'screen' },
    header('Profile', pop),
    h(
      'main',
      { class: 'page' },
      previewCard,
      section('You', name.el, meRow, avatarPanel),
      section(
        'Banner',
        bannerGrid,
        h('p', { class: 'muted' }, 'Painted banner pictures are coming later — these colours stay yours.'),
      ),
    ),
  );

  return {
    el,
    destroy() {
      name.value(); // save what was typed
    },
  };
}
