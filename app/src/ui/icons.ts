/**
 * Offline inline SVG icon library for the CabWheel cockpit.
 * Zero external icon fonts, CDNs, or filters.
 */

const base = (body: string, size = 18, className = ''): string =>
  `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  wheel: (size = 18, cls = ''): string =>
    base(
      '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M3.5 10.5h6.3M14.2 10.5h6.3M12 14.2V21"/>',
      size,
      cls,
    ),

  settings: (size = 17, cls = ''): string =>
    base(
      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.09a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
      size,
      cls,
    ),

  recenter: (size = 15, cls = ''): string =>
    base(
      '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
      size,
      cls,
    ),

  plug: (size = 15, cls = ''): string =>
    base(
      '<path d="M12 22v-5"/><path d="M9 8V2M15 8V2"/><path d="M18 8H6v4a6 6 0 0 0 12 0V8z"/>',
      size,
      cls,
    ),

  wifi: (size = 15, cls = ''): string =>
    base(
      '<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/>',
      size,
      cls,
    ),

  usb: (size = 15, cls = ''): string =>
    base(
      '<circle cx="12" cy="20" r="2"/><path d="M12 18V4"/><path d="m9 7 3-3 3 3"/><path d="M12 14l5-3V8"/><rect x="15.5" y="5.5" width="3" height="3" rx="0.5"/><path d="M12 15l-5-3V9"/><circle cx="7" cy="7.5" r="1.5"/>',
      size,
      cls,
    ),

  tether: (size = 15, cls = ''): string =>
    base(
      '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 18h.01"/><path d="M3 10a4 4 0 0 1 0 4M21 10a4 4 0 0 0 0 4"/>',
      size,
      cls,
    ),

  gyro: (size = 14, cls = ''): string =>
    base(
      '<rect x="5" y="7" width="14" height="10" rx="2" transform="rotate(-14 12 12)"/><path d="M4 18c2.5 2 5.2 3 8 3s5.5-1 8-3"/><path d="M20 6c-2.5-2-5.2-3-8-3s-5.5 1-8 3"/>',
      size,
      cls,
    ),

  slider: (size = 14, cls = ''): string =>
    base(
      '<path d="M3 12h18"/><path d="M6 8v8M18 8v8"/><rect x="9.5" y="7" width="5" height="10" rx="2" fill="currentColor" fill-opacity="0.25"/>',
      size,
      cls,
    ),

  leftBlinker: (size = 18, cls = ''): string =>
    base('<path d="M19 12H6"/><path d="m11 6-6 6 6 6"/>', size, cls),

  rightBlinker: (size = 18, cls = ''): string =>
    base('<path d="M5 12h13"/><path d="m13 6 6 6-6 6"/>', size, cls),

  hazards: (size = 18, cls = ''): string =>
    base(
      '<path d="M12 3 2.8 19.5a1 1 0 0 0 .87 1.5h16.66a1 1 0 0 0 .87-1.5L12 3z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor"/>',
      size,
      cls,
    ),

  handbrake: (size = 18, cls = ''): string =>
    base(
      '<circle cx="12" cy="12" r="7"/><path d="M4.5 7.5a10 10 0 0 0 0 9M19.5 7.5a10 10 0 0 1 0 9"/><path d="M10.2 15V9h2.2a2 2 0 0 1 0 4h-2.2"/>',
      size,
      cls,
    ),

  engine: (size = 20, cls = ''): string =>
    base('<path d="M12 2.5v8.5"/><path d="M6.8 6.4a8 8 0 1 0 10.4 0"/>', size, cls),

  lights: (size = 20, cls = ''): string =>
    base(
      '<path d="M11 6c-3.3 0-6 2.7-6 6s2.7 6 6 6h2V6h-2z"/><path d="M16 8l4-1M16 12h4M16 16l4 1"/>',
      size,
      cls,
    ),

  highBeam: (size = 20, cls = ''): string =>
    base(
      '<path d="M11 6c-3.3 0-6 2.7-6 6s2.7 6 6 6h2V6h-2z"/><path d="M16 7.5h5M16 10.5h5M16 13.5h5M16 16.5h5"/>',
      size,
      cls,
    ),

  wipers: (size = 20, cls = ''): string =>
    base(
      '<path d="M3 16c4.5-7 13.5-7 18 0"/><path d="M12 18L6.5 9.5"/><circle cx="12" cy="18" r="1.4" fill="currentColor"/><path d="M7.5 18c2.5-2.3 6.5-2.3 9 0"/>',
      size,
      cls,
    ),

  cruise: (size = 20, cls = ''): string =>
    base(
      '<path d="M5.5 18a8.5 8.5 0 1 1 13 0"/><path d="M12 14l4.5-4.5"/><circle cx="12" cy="14" r="1.5" fill="currentColor"/><path d="M7.5 7.5l1.5 1.5"/>',
      size,
      cls,
    ),

  cruiseResume: (size = 20, cls = ''): string =>
    base(
      '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 12l3-2"/>',
      size,
      cls,
    ),

  horn: (size = 20, cls = ''): string =>
    base(
      '<path d="M3 11v2a1 1 0 0 0 1 1h2.5L13 18V6L6.5 10H4a1 1 0 0 0-1 1z"/><path d="M16.5 9.2a4.5 4.5 0 0 1 0 5.6"/><path d="M19.2 6.8a8 8 0 0 1 0 10.4"/>',
      size,
      cls,
    ),

  cam1: (size = 20, cls = ''): string =>
    base(
      '<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 10l5-2.5v9L16 14z"/><path d="M9.5 10v4M8.2 11.2 9.5 10"/>',
      size,
      cls,
    ),

  cam2: (size = 20, cls = ''): string =>
    base(
      '<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 10l5-2.5v9L16 14z"/><path d="M7.8 10.8a1.5 1.5 0 0 1 2.8.7c0 1-2.8 2.5-2.8 2.5h3"/>',
      size,
      cls,
    ),

  engineBrake: (size = 20, cls = ''): string =>
    base(
      '<circle cx="12" cy="12" r="8"/><path d="M9 15V9h4a2.2 2.2 0 0 1 0 4.4H9"/><path d="M13 13.4 15.5 15.5"/><path d="M4.5 4.5l15 15" opacity="0.4"/>',
      size,
      cls,
    ),

  retarderDown: (size = 20, cls = ''): string =>
    base(
      '<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>',
      size,
      cls,
    ),

  retarderUp: (size = 20, cls = ''): string =>
    base(
      '<circle cx="12" cy="12" r="8"/><path d="M8 12h8M12 8v8"/>',
      size,
      cls,
    ),

  diffLock: (size = 20, cls = ''): string =>
    base(
      '<circle cx="6" cy="7" r="2.2"/><circle cx="18" cy="7" r="2.2"/><circle cx="6" cy="17" r="2.2"/><circle cx="18" cy="17" r="2.2"/><path d="M6 9.2v5.6M18 9.2v5.6M6 12h12"/><rect x="10" y="10" width="4" height="4" rx="0.6" fill="currentColor" fill-opacity="0.3"/>',
      size,
      cls,
    ),

  trailer: (size = 20, cls = ''): string =>
    base(
      '<rect x="2" y="6" width="13" height="9" rx="1.5"/><path d="M15 12h4l2 2v1h-6"/><circle cx="6" cy="17.5" r="2"/><circle cx="18" cy="17.5" r="2"/>',
      size,
      cls,
    ),

  beacon: (size = 20, cls = ''): string =>
    base(
      '<path d="M8 18h8l-1-6a3 3 0 0 0-6 0l-1 6z"/><path d="M6 18h12"/><path d="M12 3v3M4.5 7.5l2 2M19.5 7.5l-2 2M3 13h2M19 13h2"/>',
      size,
      cls,
    ),

  axleLift: (size = 20, cls = ''): string =>
    base(
      '<path d="M3 17h18"/><circle cx="7" cy="14" r="2.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 17v-3.5m0 0-2 2m2-2 2 2"/>',
      size,
      cls,
    ),

  shiftUp: (size = 18, cls = ''): string =>
    base('<path d="m6 15 6-6 6 6"/>', size, cls),

  shiftDown: (size = 18, cls = ''): string =>
    base('<path d="m6 9 6 6 6-6"/>', size, cls),

  dash: (size = 16, cls = ''): string =>
    base(
      '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
      size,
      cls,
    ),

  gear: (size = 16, cls = ''): string =>
    base(
      '<path d="M6 6v12M12 6v12M18 6v6M6 12h12"/><circle cx="6" cy="5" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="18" cy="5" r="1"/><circle cx="6" cy="19" r="1"/><circle cx="12" cy="19" r="1"/>',
      size,
      cls,
    ),

  warning: (size = 15, cls = ''): string =>
    base(
      '<path d="M12 3 2.8 19.5a1 1 0 0 0 .87 1.5h16.66a1 1 0 0 0 .87-1.5L12 3z"/><path d="M12 9v5"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor"/>',
      size,
      cls,
    ),

  check: (size = 15, cls = ''): string =>
    base('<path d="M20 6 9 17l-5-5"/>', size, cls),

  close: (size = 17, cls = ''): string =>
    base('<path d="M18 6 6 18M6 6l12 12"/>', size, cls),

  trash: (size = 14, cls = ''): string =>
    base(
      '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
      size,
      cls,
    ),

  rotate: (size = 36, cls = ''): string =>
    base(
      '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M12 17h.01"/><path d="M20.5 7.5A9 9 0 0 1 22 12M3.5 16.5A9 9 0 0 1 2 12"/><path d="m22 12-2.5-1.5M2 12l2.5 1.5"/>',
      size,
      cls,
    ),
} as const;
