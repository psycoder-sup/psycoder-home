// Article / Project tabs: an accessible tablist (click, arrow keys, Home/End). The lists
// themselves are rendered at build time; the selected tab is kept in the URL hash.

export function mountTabs(root: HTMLElement) {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const keyOf = (tab: HTMLButtonElement) => tab.id.replace('tab-', '');

  const select = (tab: HTMLButtonElement, focus = false) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')!)!.hidden = !on;
    }
    if (focus) tab.focus();
    history.replaceState(null, '', `#${keyOf(tab)}`);
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      const next =
        e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length]
        : e.key === 'ArrowLeft' ? tabs[(i - 1 + tabs.length) % tabs.length]
        : e.key === 'Home' ? tabs[0]
        : e.key === 'End' ? tabs[tabs.length - 1]
        : null;
      if (next) {
        e.preventDefault();
        select(next, true);
      }
    });
  });

  const fromHash = tabs.find((t) => `#${keyOf(t)}` === location.hash);
  if (fromHash) select(fromHash);
}
