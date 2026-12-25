const P = {
  food: '<path d="M11 22V9h2v13zM12 1l3 4-3 4-3-4zM5 6l5 2v4L5 10zM19 6l-5 2v4l5-2zM5 12l5 2v4l-5-2zM19 12l-5 2v4l5-2z"/>',
  clay: '<path d="M3 14c1-6 5-9 9-9s8 3 9 9l-2 6H5z"/><path d="M7 12c1-3 3-4 5-4v3c-2 0-3 1-4 2z" fill="#fff" opacity=".3"/>',
  ore: '<path d="M4 9l6-6 8 2 4 8-4 8H7l-5-6z"/><path d="M8 9h3v3H8zM14 8h2v2h-2zM12 14h4v3h-4zM6 14h2v2H6z" fill="#e07b45"/>',
  brick: '<path d="M2 5h9v6H2zM13 5h9v6h-9zM2 13h4v6H2zM8 13h9v6H8zM19 13h3v6h-3z"/>',
  iron: '<path d="M6 7h12l4 11H2z"/><path d="M8 9h8l1 3H7z" fill="#fff" opacity=".4"/>',
  coal: '<path d="M3 15l3-7 6-4 7 3 3 7-3 6-8 1-6-1z" fill="#3a3f44" stroke="currentColor" stroke-width="1.300"/><path d="M8 9l4-2 3 3-4 3zM14 14l4-1 1 4-4 1z" fill="#fff" opacity=".4"/>',
  coin: '<circle cx="9" cy="14" r="7.500"/><circle cx="9" cy="14" r="5" fill="#000" opacity=".28"/><path d="M8 10.500h2v7H8z"/><path d="M12 4a7 7 0 0 1 4.500 12.500 9.500 9.500 0 0 0-8-11.800A7 7 0 0 1 12 4z" opacity=".7"/>',
  guard: '<path d="M12 2l8 3v6c0 5-3 9-8 11-5-2-8-6-8-11V5z"/><path d="M12 5v14c-3-2-5-5-5-8V7z" fill="#000" opacity=".3"/>',
  towns:
    '<path d="M1 11l5-5 5 5v3H1zM13 9l5-6 5 6v5H13z"/><path d="M2 14h8v7H2zM14 14h8v7h-8z" opacity=".7"/><path d="M5 17h2v4H5zM17 16h2v5h-2z" fill="#000" opacity=".45"/>',
  wood: '<path d="M2 13h13v7H2zM5 5h12v7H5z"/><path d="M16 13a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM18 5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z" opacity=".65"/>',
  stone: '<path d="M7 5l8-2 6 7-2 9-9 2-7-5 1-7z"/><path d="M7 5l3 6 9-1-4-7z" fill="#fff" opacity=".35"/>',
  cloth: '<path d="M4 3h13v14a3 3 0 0 0 3 3H8a4 4 0 0 1-4-4z"/><path d="M4 7h13v2H4zM4 12h13v2H4z" fill="#000" opacity=".3"/>',
  people:
    '<circle cx="8" cy="7" r="4"/><path d="M1 21v-3a7 7 0 0 1 14 0v3z"/><circle cx="17" cy="8" r="3" opacity=".7"/><path d="M17 21v-3a9 9 0 0 0-1-4 6 6 0 0 1 7 5v2z" opacity=".7"/>',
  spirit: '<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-2 1-4 2-5 0 2 1 3 2 3 0-4 0-7 2-10z"/>',
  sun: '<circle cx="12" cy="12" r="5.5"/><path d="M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM4 5.400l1.400-1.400L8 6.600 6.600 8zM16 17.400l1.400-1.400L20 18.600 18.600 20zM4 18.600L6.600 16 8 17.400 5.400 20zM16 6.600L18.600 4 20 5.400 17.400 8z"/>',
  moon: '<path d="M15 2a10 10 0 1 0 7 14A9 9 0 0 1 15 2z"/>',
  cloud: '<path d="M6 19a5 5 0 0 1-.5-10A7 7 0 0 1 19 10a4.500 4.500 0 0 1-.5 9z"/>',
  rain: '<path d="M6 14a4.500 4.500 0 0 1-.5-9A6.500 6.500 0 0 1 18 6a4 4 0 0 1 0 8z"/><path d="M7 16h2l-2 6H5zM12 16h2l-2 6h-2zM17 16h2l-2 6h-2z" fill="#8fd3e8"/>',
  thunder:
    '<path d="M6 13a4.500 4.500 0 0 1-.5-9A6.500 6.500 0 0 1 18 5a4 4 0 0 1 0 8z"/><path d="M12 11h5l-3 4h3l-7 8 2-6H9z" fill="#f0c457"/>',
  hail: '<path d="M6 13a4.500 4.500 0 0 1-.5-9A6.500 6.500 0 0 1 18 5a4 4 0 0 1 0 8z"/><circle cx="7" cy="17" r="2" fill="#dff4fb"/><circle cx="13" cy="20" r="2.300" fill="#dff4fb"/><circle cx="18" cy="16.500" r="1.800" fill="#dff4fb"/>',
  gale: '<path d="M2 8h12a2.500 2.500 0 1 0-2.500-2.500H9A5 5 0 1 1 14 10.500H2zM2 12h16a3 3 0 1 1-3 3h2.200a.8.8 0 1 0 .8-.8H2zM2 16h8a3 3 0 1 1-3 3h2.200a.8.8 0 1 0 .8-.8H2z"/>',
  snow: '<path d="M11 1h2v22h-2zM1.970 7.400l1-1.700 19 11-1 1.700zM20.970 5.700l1 1.700-19 11-1-1.700z"/><path d="M8 2l4 4 4-4v3l-4 4-4-4zM8 22l4-4 4 4v-3l-4-4-4 4z"/>',
  frost:
    '<path d="M10 3a2.500 2.500 0 0 1 5 0v11a5 5 0 1 1-5 0z"/><path d="M11.500 17h2v3h-2zM17 5h5v2h-5zM17 9h4v2h-4z" fill="#8fd3e8"/>',
  heat: '<path d="M9 3a2.500 2.500 0 0 1 5 0v11a5 5 0 1 1-5 0z"/><path d="M10.500 6h2v11h-2zM17 4h5v2h-5zM17 8h4v2h-4z" fill="#ff5b3d"/>',
  fog: '<path d="M3 6h14v2H3zM6 10h16v2H6zM2 14h15v2H2zM6 18h14v2H6z"/>',
  flood:
    '<path d="M12 2l8 6v6l-3-1.500-3 1.500-2-1-2 1-3-1.500L4 14V8z"/><path d="M2 16c3-2 4 1 6.500 0s3.500-2 6 0 4 0 7.500-1v3c-3 2-5 1-7 0s-4 1-6.500 1S5 17 2 19zM2 21c3-1 5 0 7 0s4-2 6 0 4 0 7-1v3H2z" fill="#8fd3e8"/>',
  bell: '<path d="M10.500 1h3v2.200A6.500 6.500 0 0 1 18.500 10v5l2.500 3v1H3v-1l2.500-3v-5a6.500 6.500 0 0 1 5-6.800zM9 20.500h6a3 3 0 0 1-6 0z"/>',
  build: '<path d="M3 4l5-2 8 4 3-1 2 3-3 3-3-1-1 2-4-2 1-2-4-2zM9 10l4 2-6 11-4-2z"/>',
  dig: '<path d="M15 2l7 7-2 2-2-1-6 6 1 3-4 4-7-7 4-4 3 1 6-6-1-2z"/>',
  trade: '<path d="M14 3l8 5-8 5v-3H3V6h11zM10 11l-8 5 8 5v-3h11v-4H10z"/>',
  lore: '<path d="M2 4c4-1 7 0 10 2 3-2 6-3 10-2v15c-4-1-7 0-10 2-3-2-6-3-10-2z"/><path d="M11 6h2v15h-2zM4.500 8c2 0 3 0 5 1v2c-2-1-3-1-5-1zM19.500 8c-2 0-3 0-5 1v2c2-1 3-1 5-1z" fill="#000" opacity=".35"/>',
  skip: '<path d="M2 4l8 8-8 8zM10 4l8 8-8 8zM19 4h3v16h-3z"/>',
  heart: '<path d="M12 21C4 15 2 11 2 7.500a5 5 0 0110-1.500 5 5 0 0110 1.500C22 11 20 15 12 21z"/>',
  home: '<path d="M12 3l10 9h-3v9h-5v-6h-4v6H5v-9H2z"/>',
  pause: '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>',
  play: '<path d="M7 3l13 9-13 9z"/>',
  fast: '<path d="M3 4l9 8-9 8zM12 4l9 8-9 8z"/>',
  turn: '<path d="M12 4a8 8 0 1 1-7.700 10h2.900A5.200 5.200 0 1 0 12 6.800V10L6 5.500 12 1z"/>',
  ok: '<path d="M9 19L2 12l3-3 4 4L19 3l3 3z"/>',
  x: '<path d="M5 3l7 7 7-7 2 2-7 7 7 7-2 2-7-7-7 7-2-2 7-7-7-7z"/>',
  sound: '<path d="M3 9h4l6-5v16l-6-5H3zM16 8a6 6 0 0 1 0 8zM18 4a10 10 0 0 1 0 16v-2.500a7.500 7.500 0 0 0 0-11z"/>',
  heart: '<path d="M12 21L3 12a5.500 5.500 0 0 1 9-7 5.500 5.500 0 0 1 9 7z"/>',
  arrow: '<path d="M13 4l8 8-8 8v-5H3V9h10z"/>',
};
P.squall = P.gale;
P.dry = '<path d="M13 1L4 13h6l-2 10L20 9h-7z"/>';
P.twister = '<path d="M2 3h20v3H2zM5 8h15v2.500H5zM8 12.500h10V15H8zM10 17h6v2h-6zM11.500 20.500h3V23h-3z"/>';
P.icestorm =
  '<path d="M6 11a4 4 0 0 1-.5-8A6.500 6.500 0 0 1 18 4a3.500 3.500 0 0 1 0 7z"/><path d="M5 13h4l-2 9zM10.500 13h4l-2 7zM16 13h4l-2 9z" fill="#bfe8f5"/>';
P.dust =
  '<path d="M2 5h13v2H2zM7 9h15v2H7zM2 13h17v2H2zM6 17h12v2H6z"/><path d="M18 4h3v3h-3zM2 9h3v2H2zM21 14h2v3h-2zM2 18h2v2H2z" fill="#e0b070"/>';
P.icejam =
  '<path d="M2 11l6-7 5 4 5-5 4 8z" fill="#dff4fb"/><path d="M2 14c3-2 4 1 6.500 0s3.500-2 6 0 4 0 7.500-1v3c-3 2-5 1-7 0s-4 1-6.500 1S5 15 2 17zM2 20c3-1 5 0 7 0s4-2 6 0 4 0 7-1v3H2z" fill="#8fd3e8"/>';
P.cold = '<path d="M1 7h22v3H1z" fill="#7db8ff"/><path d="M2 10h6l-3 7zM9 10h6l-3 7zM16 10h6l-3 7z" fill="#7db8ff"/>';
P.warm =
  '<path d="M1 14h22v3H1z" fill="#ff8a5c"/><path d="M2 14a3.500 3.500 0 0 1 7 0zM8.500 14a3.500 3.500 0 0 1 7 0zM15 14a3.500 3.500 0 0 1 7 0z" fill="#ff8a5c"/>';
P.deluge = P.flood;
P.blizzard = P.snow;
export const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[k] || P.cloud}</svg>`;
const cache = {};
export function iconImage(k, colour) {
  const id = k + colour;
  if (cache[id]) return cache[id].complete && cache[id].naturalWidth ? cache[id] : null;
  const im = (cache[id] = new Image());
  im.src =
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="64" height="64" fill="${colour}">${P[k] || P.cloud}</svg>`,
    );
  return null;
}
