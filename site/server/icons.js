// Small inline SVG icons (24×24, drawn with the current text colour). Names are what the
// admin page offers for service cards and feature boxes.
const S = (body, fill = false) => `<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'}>${body}</svg>`;

const ICONS = {
  dog: S('<path d="M5 9 3.5 4.5 8 6.5h8l4.5-2L19 9"/><path d="M5 9c0 6 3 10 7 10s7-4 7-10"/><circle cx="9.5" cy="11.5" r=".9" fill="currentColor"/><circle cx="14.5" cy="11.5" r=".9" fill="currentColor"/><path d="M11 15h2l-1 1.2z"/><path d="M10.5 17.2c1 .6 2 .6 3 0"/>'),
  paw: S('<ellipse cx="7" cy="8.5" rx="1.8" ry="2.4"/><ellipse cx="11" cy="6" rx="1.8" ry="2.4"/><ellipse cx="15.5" cy="6.5" rx="1.8" ry="2.4"/><ellipse cx="18.5" cy="10.5" rx="1.7" ry="2.2"/><path d="M8 17c0-3 2.2-5.5 4.5-5.5S17 14 17 17c0 2-1.6 2.8-3 2.3-1-.4-2-.4-3 0-1.4.5-3-.3-3-2.3z"/>', true),
  grooming: S('<circle cx="6" cy="18" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M7.5 16 15 3"/><path d="M10.5 16 6 8"/><path d="M16 4h4v3h-4zM17 7v12a1.5 1.5 0 0 0 3 0V7"/>'),
  bag: S('<path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/><path d="M9.5 13.5c.8 1 1.6 1.5 2.5 1.5s1.7-.5 2.5-1.5"/>'),
  dollar: S('<path d="M12 2v20"/><path d="M17 6.5c-1-1.3-2.8-2-5-2-3 0-4.5 1.5-4.5 3.3 0 4.4 9.5 2.4 9.5 7.2 0 2-2 3.5-5 3.5-2.4 0-4.3-.8-5.3-2.3"/>'),
  shield: S('<path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6z"/><path d="M12 2.5v19"/>'),
  pin: S('<path d="M12 21.5s-7-6.6-7-12a7 7 0 0 1 14 0c0 5.4-7 12-7 12z"/><circle cx="12" cy="9.5" r="2.6"/>'),
  heart: S('<path d="M12 20.5S3 15 3 8.8A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 9 2.4c0 6.2-9 11.7-9 11.7z"/>', true),
  star: S('<path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/>', true),
  ruler: S('<path d="m3.5 16.5 13-13 4 4-13 13z"/><path d="m7 13 1.8 1.8M9.5 10.5l1.8 1.8M12 8l1.8 1.8M14.5 5.5l1.8 1.8"/>'),
  calendar: S('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h3v3H8z" fill="currentColor"/>'),
  gem: S('<path d="M6.5 4h11l3.5 5-9 11.5L3 9z"/><path d="M3 9h18M9.5 4 8 9l4 11.5L16 9l-1.5-5"/>'),
  check: S('<circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none"/><path d="m7.5 12.3 3 3 6-6.3" stroke="#fff"/>'),
  phone: S('<path d="M5 3.5h3.5l1.8 4.5-2.3 1.5a11 11 0 0 0 6.5 6.5l1.5-2.3 4.5 1.8V19a1.8 1.8 0 0 1-1.9 1.8C10.5 20.3 3.7 13.5 3.2 5.4A1.8 1.8 0 0 1 5 3.5z"/>', true),
  mail: S('<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 6.5 9 6.5 9-6.5"/>'),
  clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'),
  facebook: S('<path d="M14 8h3V4h-3c-2.8 0-4.5 1.8-4.5 4.5V11H7v4h2.5v7h4v-7h3l.5-4h-3.5V8.8c0-.5.3-.8.8-.8z"/>', true),
  instagram: S('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1" fill="currentColor"/>'),
  google: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.5z"/><path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3A11.5 11.5 0 0 0 12 23.5z"/><path fill="#FBBC05" d="M5.6 14.2a6.9 6.9 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4z"/><path fill="#EA4335" d="M12 5.1c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.8 6.8l3.8 3C6.5 7.1 9 5.1 12 5.1z"/></svg>',
  plus: S('<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M12 7.5v9M7.5 12h9" stroke="#fff" stroke-width="2.2"/>'),
  minus: S('<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M7.5 12h9" stroke="#fff" stroke-width="2.2"/>'),
  chevron: S('<path d="m6 9 6 6 6-6"/>'),
  left: S('<path d="m15 5-7 7 7 7"/>'),
  right: S('<path d="m9 5 7 7-7 7"/>'),
  arrow: S('<path d="M4 12h15M13 6l6 6-6 6"/>'),
  menu: S('<path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17"/>'),
  close: S('<path d="M5 5l14 14M19 5 5 19"/>'),
};
// Larger line drawings for the "Everything Your Pup Needs" cards (64×64, purple outline,
// in the style of the old theme's pet-care icons).
const L = (body) => `<svg viewBox="0 0 64 64" width="1em" height="1em" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const SERVICE = {
  dog: L('<path d="M20 14c-6-2-12 2-13 9-1 6 1 12 5 13 3 1 5-2 6-5"/><path d="M44 14c6-2 12 2 13 9 1 6-1 12-5 13-3 1-5-2-6-5"/><path d="M18 22c3-6 8-9 14-9s11 3 14 9c2 5 2 11 1 16-2 9-8 15-15 15s-13-6-15-15c-1-5-1-11 1-16z"/><path d="M24 30c1.5-1.5 3.5-1.5 5 0M35 30c1.5-1.5 3.5-1.5 5 0"/><path d="M29 38h6l-3 3z" fill="currentColor"/><path d="M32 41v3c-1 2-4 3-6 1M32 44c1 2 4 3 6 1"/>'),
  paw: L('<path d="M20 44c0-8 6-15 12-15s12 7 12 15c0 6-4 9-8 8-2.6-.6-5.4-.6-8 0-4 1-8-2-8-8z"/><ellipse cx="17" cy="27" rx="4.5" ry="6" transform="rotate(-20 17 27)"/><ellipse cx="26" cy="16" rx="4.5" ry="6.2" transform="rotate(-6 26 16)"/><ellipse cx="38" cy="16" rx="4.5" ry="6.2" transform="rotate(6 38 16)"/><ellipse cx="47" cy="27" rx="4.5" ry="6" transform="rotate(20 47 27)"/>'),
  grooming: L('<circle cx="13" cy="52" r="4.5"/><circle cx="23" cy="52" r="4.5"/><path d="M15.5 48 22 12M20.5 48 14 12"/><path d="M33 8c3 0 5 2 5 5v14c0 3-2 5-5 5s-5-2-5-5V13c0-3 2-5 5-5z"/><path d="M31 14v12M35 14v12"/><path d="M33 32v22"/><path d="M44 8h8v40h-8z"/><path d="M48 13h4M48 18h4M48 23h4M48 28h4M48 33h4M48 38h4M48 43h4"/><circle cx="48" cy="54" r="5"/><circle cx="48" cy="54" r="1.4" fill="currentColor"/>'),
  bag: L('<path d="M14 22h36l-3 30c-.3 2.5-2.4 4-5 4H22c-2.6 0-4.7-1.5-5-4z"/><path d="M24 22v-5a8 8 0 0 1 16 0v5"/><path d="M24 38c2.4 3 5 4.5 8 4.5s5.6-1.5 8-4.5"/>'),
};
const serviceIcon = (name) => SERVICE[name] || ICONS[name] || ICONS.paw;

// Icons for the plain "Why Choose Mother Puppers" boxes, as on the WordPress site:
// Font Awesome Free solid shapes (CC BY 4.0, fontawesome.com) and a thin map pin.
const FA = (vb, d) => `<svg viewBox="${vb}" width="1em" height="1em" aria-hidden="true" focusable="false" fill="currentColor"><path d="${d}"/></svg>`;
const SOLID = {
  dollar: FA('0 0 288 512', 'M209.2 233.4l-108-31.6C88.7 198.2 80 186.5 80 173.5c0-16.3 13.2-29.5 29.5-29.5h66.3c12.2 0 24.2 3.7 34.2 10.5 6.1 4.1 14.3 3.1 19.5-2l34.8-34c7.1-6.9 6.1-18.4-1.8-24.5C238 74.8 207.4 64.1 176 64V16c0-8.8-7.2-16-16-16h-32c-8.8 0-16 7.2-16 16v48h-2.5C45.8 64-5.4 118.7.5 183.6c4.2 46.1 39.4 83.6 83.8 96.6l102.5 30c12.5 3.7 21.2 15.3 21.2 28.3 0 16.3-13.2 29.5-29.5 29.5h-66.3C100 368 88 364.3 78 357.5c-6.1-4.1-14.3-3.1-19.5 2l-34.8 34c-7.1 6.9-6.1 18.4 1.8 24.5 24.5 19.2 55.1 29.9 86.5 30v48c0 8.8 7.2 16 16 16h32c8.8 0 16-7.2 16-16v-48.2c46.6-.9 90.3-28.6 105.7-72.7 21.5-61.6-14.6-124.8-72.5-141.7z'),
  shield: FA('0 0 512 512', 'M466.5 83.7l-192-80a48.15 48.15 0 0 0-36.9 0l-192 80C27.7 91.1 16 108.6 16 128c0 198.5 114.5 335.7 221.5 380.3 11.8 4.9 25.1 4.9 36.9 0C360.1 472.6 496 349.3 496 128c0-19.4-11.7-36.9-29.5-44.3zM256.1 446.3l-.1-381 175.9 73.3c-3.3 151.4-82.1 261.1-175.8 307.7z'),
  heart: FA('0 0 512 512', 'M462.3 62.6C407.5 15.9 326 24.3 275.7 76.2L256 96.5l-19.7-20.3C186.1 24.3 104.5 15.9 49.7 62.6c-62.8 53.6-66.1 149.8-9.9 207.9l193.5 199.8c12.5 12.9 32.8 12.9 45.3 0l193.5-199.8c56.3-58.1 53-154.3-9.8-207.9z'),
  pin: '<svg viewBox="0 0 32 32" width="1em" height="1em" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M16 30.5c-.6 0-9.5-11.2-9.5-18a9.5 9.5 0 0 1 19 0c0 6.8-8.9 18-9.5 18z"/><circle cx="16" cy="12.5" r="4"/></svg>',
};
const BULLETS = {
  // List bullets from the WordPress pages (Font Awesome Free) and the theme's outline paw.
  bone: FA('0 0 640 512', 'M598.88 244.56c25.2-12.6 41.12-38.36 41.12-66.53v-7.64C640 129.3 606.7 96 565.61 96c-32.02 0-60.44 20.49-70.57 50.86-7.68 23.03-11.6 45.14-38.11 45.14H183.06c-27.38 0-31.58-25.54-38.11-45.14C134.83 116.49 106.4 96 74.39 96 33.3 96 0 129.3 0 170.39v7.64c0 28.17 15.92 53.93 41.12 66.53 9.43 4.71 9.43 18.17 0 22.88C15.92 280.04 0 305.8 0 333.97v7.64C0 382.7 33.3 416 74.38 416c32.02 0 60.44-20.49 70.57-50.86 7.68-23.03 11.6-45.14 38.11-45.14h273.87c27.38 0 31.58 25.54 38.11 45.14C505.17 395.51 533.6 416 565.61 416c41.08 0 74.38-33.3 74.38-74.39v-7.64c0-28.18-15.92-53.93-41.12-66.53-9.42-4.71-9.42-18.17.01-22.88z'),
  dogsolid: FA('0 0 576 512', 'M298.06,224,448,277.55V496a16,16,0,0,1-16,16H368a16,16,0,0,1-16-16V384H192V496a16,16,0,0,1-16,16H112a16,16,0,0,1-16-16V282.09C58.84,268.84,32,233.66,32,192a32,32,0,0,1,64,0,32.06,32.06,0,0,0,32,32ZM544,112v32a64,64,0,0,1-64,64H448v35.58L320,197.87V48c0-14.25,17.22-21.39,27.31-11.31L374.59,64h53.63c10.91,0,23.75,7.92,28.62,17.69L464,96h64A16,16,0,0,1,544,112Zm-112,0a16,16,0,1,0-16,16A16,16,0,0,0,432,112Z'),
  clocksolid: FA('0 0 512 512', 'M256,8C119,8,8,119,8,256S119,504,256,504,504,393,504,256,393,8,256,8Zm92.49,313h0l-20,25a16,16,0,0,1-22.49,2.5h0l-67-49.72a40,40,0,0,1-15-31.23V112a16,16,0,0,1,16-16h32a16,16,0,0,1,16,16V256l58,42.5A16,16,0,0,1,348.49,321Z'),
  calendaralt: FA('0 0 448 512', 'M148 288h-40c-6.6 0-12-5.4-12-12v-40c0-6.6 5.4-12 12-12h40c6.6 0 12 5.4 12 12v40c0 6.6-5.4 12-12 12zm108-12v-40c0-6.6-5.4-12-12-12h-40c-6.6 0-12 5.4-12 12v40c0 6.6 5.4 12 12 12h40c6.6 0 12-5.4 12-12zm96 0v-40c0-6.6-5.4-12-12-12h-40c-6.6 0-12 5.4-12 12v40c0 6.6 5.4 12 12 12h40c6.6 0 12-5.4 12-12zm-96 96v-40c0-6.6-5.4-12-12-12h-40c-6.6 0-12 5.4-12 12v40c0 6.6 5.4 12 12 12h40c6.6 0 12-5.4 12-12zm-96 0v-40c0-6.6-5.4-12-12-12h-40c-6.6 0-12 5.4-12 12v40c0 6.6 5.4 12 12 12h40c6.6 0 12-5.4 12-12zm192 0v-40c0-6.6-5.4-12-12-12h-40c-6.6 0-12 5.4-12 12v40c0 6.6 5.4 12 12 12h40c6.6 0 12-5.4 12-12zm96-260v352c0 26.5-21.5 48-48 48H48c-26.5 0-48-21.5-48-48V112c0-26.5 21.5-48 48-48h48V12c0-6.6 5.4-12 12-12h40c6.6 0 12 5.4 12 12v52h128V12c0-6.6 5.4-12 12-12h40c6.6 0 12 5.4 12 12v52h48c26.5 0 48 21.5 48 48zm-48 346V160H48v298c0 3.3 2.7 6 6 6h340c3.3 0 6-2.7 6-6z'),
  pawline: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><ellipse cx="5.6" cy="10.2" rx="1.9" ry="2.5" transform="rotate(-18 5.6 10.2)"/><ellipse cx="9.4" cy="5.6" rx="1.9" ry="2.6" transform="rotate(-6 9.4 5.6)"/><ellipse cx="14.6" cy="5.6" rx="1.9" ry="2.6" transform="rotate(6 14.6 5.6)"/><ellipse cx="18.4" cy="10.2" rx="1.9" ry="2.5" transform="rotate(18 18.4 10.2)"/><path d="M7.2 17.4c0-3.3 2.4-6.4 4.8-6.4s4.8 3.1 4.8 6.4c0 2.3-1.6 3.3-3.1 2.9-1.1-.3-2.3-.3-3.4 0-1.5.4-3.1-.6-3.1-2.9z"/></svg>',
  checkbox: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="21" height="21" rx="4" fill="#5eb342"/><path d="m6.5 12.3 3.6 3.6 7.4-7.8" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const bulletIcon = (name) => BULLETS[name] || ICONS[name] || BULLETS.pawline;
// Icons in the purple circles on About, as on WordPress (Font Awesome Free; thin pin like Line Awesome).
const CIRCLE = {
  star: FA('0 0 576 512', 'M259.3 17.8L194 150.2 47.9 171.5c-26.2 3.8-36.7 36.1-17.7 54.6l105.7 103-25 145.5c-4.5 26.3 23.2 46 46.4 33.7L288 439.6l130.7 68.7c23.2 12.2 50.9-7.4 46.4-33.7l-25-145.5 105.7-103c19-18.5 8.5-50.8-17.7-54.6L382 150.2 316.7 17.8c-11.7-23.6-45.6-23.9-57.4 0z'),
  calendar: FA('0 0 448 512', 'M0 464c0 26.5 21.5 48 48 48h352c26.5 0 48-21.5 48-48V192H0v272zm64-192c0-8.8 7.2-16 16-16h96c8.8 0 16 7.2 16 16v96c0 8.8-7.2 16-16 16H80c-8.8 0-16-7.2-16-16v-96zM400 64h-48V16c0-8.8-7.2-16-16-16h-32c-8.8 0-16 7.2-16 16v48H160V16c0-8.8-7.2-16-16-16h-32c-8.8 0-16 7.2-16 16v48H48C21.5 64 0 85.5 0 112v48h448v-48c0-26.5-21.5-48-48-48z'),
  paw: FA('0 0 512 512', 'M256 224c-79.41 0-192 122.76-192 200.25 0 34.9 26.81 55.75 71.74 55.75 48.84 0 81.09-25.08 120.26-25.08 39.51 0 71.85 25.08 120.26 25.08 44.93 0 71.74-20.85 71.74-55.75C448 346.76 335.41 224 256 224zm-147.28-12.61c-10.4-34.65-42.44-57.09-71.56-50.13-29.12 6.96-44.29 40.69-33.89 75.34 10.4 34.65 42.44 57.09 71.56 50.13 29.12-6.96 44.29-40.69 33.89-75.34zm84.72-20.78c30.94-8.14 46.42-49.94 34.58-93.36s-46.52-72.01-77.46-63.87-46.42 49.94-34.58 93.36c11.84 43.42 46.53 72.02 77.46 63.87zm281.39-29.34c-29.12-6.96-61.15 15.48-71.56 50.13-10.4 34.65 4.77 68.38 33.89 75.34 29.12 6.96 61.15-15.48 71.56-50.13 10.4-34.65-4.77-68.38-33.89-75.34zm-156.27 29.34c30.94 8.14 65.62-20.45 77.46-63.87 11.84-43.42-3.64-85.21-34.58-93.36s-65.62 20.45-77.46 63.87c-11.84 43.42 3.64 85.22 34.58 93.36z'),
  gem: FA('0 0 576 512', 'M464 0H112c-4 0-7.8 2-10 5.4L2 152.6c-2.9 4.4-2.6 10.2.7 14.2l276 340.8c4.8 5.9 13.8 5.9 18.6 0l276-340.8c3.3-4.1 3.6-9.8.7-14.2L474.1 5.4C471.8 2 468.1 0 464 0zm-19.3 48l63.3 96h-68.4l-51.7-96h56.8zm-202.1 0h90.7l51.7 96H191l51.6-96zm-111.3 0h56.8l-51.7 96H68l63.3-96zm-43 144h51.4L208 352 88.3 192zm102.9 0h193.6L288 435.3 191.2 192zM368 352l68.2-160h51.4L368 352z'),
  pin: '<svg viewBox="0 0 32 32" width="1em" height="1em" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="16" cy="10" r="6"/><path d="M16 16v13"/><circle cx="14" cy="8.5" r="1.4" fill="currentColor" stroke="none"/></svg>',
};
const circleIcon = (name) => CIRCLE[name] || ICONS[name] || ICONS.paw;
const featureIcon = (name) => SOLID[name] || ICONS[name] || ICONS.paw;

// The paw used as a list bullet on service pages.
ICONS.pawlist = ICONS.paw;

const icon = (name) => ICONS[name] || ICONS.paw;
// The icons someone can pick on the admin page.
const CHOOSABLE = ['dog', 'paw', 'grooming', 'bag', 'dollar', 'shield', 'pin', 'heart', 'star', 'ruler', 'calendar', 'gem', 'check', 'phone', 'mail', 'clock'];

module.exports = { circleIcon, bulletIcon, icon, serviceIcon, featureIcon, ICONS, CHOOSABLE };
