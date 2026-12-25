// SnapDOM reads this once while loading. Without empty addresses, a filled Material
// Symbols icon makes it request a font from Google even when the site hosts its own.
Object.assign(window, {
  __SNAPDOM_ICON_FONTS__: {
    materialIconsFilled: '',
    materialIconsOutlined: '',
    materialIconsRound: '',
    materialIconsSharp: '',
  },
})
