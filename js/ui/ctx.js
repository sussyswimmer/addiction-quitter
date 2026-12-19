// Shared app context. app.js fills this in; view modules read from it.
// Keeping it in its own module avoids circular imports between views.
export const ctx = {
  /** @type {import('../store.js').State} */
  state: null,
  tree: null, // tree.js controller for the active tracker (null during onboarding)
  fx: null, // fx.js particle layer
  tab: 'home',
  sequence: false, // true while the relapse animation runs (blocks other overlays)

  // Filled in by app.js:
  go(_tab) {},
  refresh() {}, // re-render home and the visible tab from state
  trackerChanged() {}, // tracker replaced (onboarding, switch, import, erase)
  replaceState(_next) {},
  undoRelapse() {},
  checkMilestones() {},
  treeGrowth(_ms) { return 0; },
};
