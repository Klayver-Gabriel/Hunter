export function initNavigationCollapse(preferences) {
  const nav = document.getElementById('guild-navigation');
  const toggle = document.getElementById('guild-nav-toggle');
  const desktopNavigation = matchMedia('(min-width: 721px)');
  let collapsed = preferences.load().value.navCollapsed;

  function render() {
    const shouldCollapse = collapsed && desktopNavigation.matches;
    nav.hidden = shouldCollapse;
    document.documentElement.dataset.navCollapsed = String(shouldCollapse);
    toggle.setAttribute('aria-expanded', String(!shouldCollapse));
    const label = shouldCollapse ? 'Ampliar menu de navegação' : 'Minimizar menu de navegação';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
  }

  toggle.addEventListener('click', () => {
    collapsed = !collapsed;
    render();
    preferences.saveNavigationCollapsed(collapsed);
  });
  desktopNavigation.addEventListener('change', render);
  render();
}
