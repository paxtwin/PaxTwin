// What the desktop app's own smoke report (`--smoke`) must show; shared by desktop-smoke.mjs and exe-test.mjs.
export const smokeOk = rep => !!(rep && rep.ok && rep.ui && rep.ui.desktop && rep.ui.version && rep.ui.startScreen && rep.ui.pageMenusHidden
  && rep.ui.modules.includes('finance:preview') && rep.library && rep.library.versions === 1 && rep.library.run.passengers > 50
  && rep.settings && rep.settings.ok);
