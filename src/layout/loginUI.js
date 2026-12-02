export function showWorkspace(mode) {
  document.getElementById('login-screen').hidden = true;
  document.getElementById('sheet-picker').hidden = true;
  for (const element of document.querySelectorAll('#app, .guild-nav, #guild-nav-toggle, .skip-link, #save-indicator')) element.hidden = false;
  const collapsedOnDesktop = document.documentElement.dataset.navCollapsed === 'true' && matchMedia('(min-width: 721px)').matches;
  document.querySelector('.guild-nav').hidden = collapsedOnDesktop;
  document.querySelector('.app-footer').textContent = mode === 'local' ? 'Cheets · Armazenamento neste navegador' : 'Cheets · Fichas da sua conta';
  const pickerButton = document.getElementById('btn-my-sheets');
  if (pickerButton) pickerButton.hidden = mode !== 'remote';
  document.documentElement.dataset.appState = 'workspace';
}

export function showSheetPicker() {
  document.getElementById('login-screen').hidden = true;
  document.getElementById('sheet-picker').hidden = false;
  for (const element of document.querySelectorAll('#app, .guild-nav, #guild-nav-toggle, .skip-link, #save-indicator')) element.hidden = true;
  document.documentElement.dataset.appState = 'picker';
}

export function chooseLogin({ enabled, unavailable, error = false }) {
  const google = document.getElementById('login-google'), local = document.getElementById('login-local');
  const status = document.getElementById('login-status'), retry = document.getElementById('login-retry');
  google.disabled = !enabled || unavailable; local.disabled = false; retry.hidden = !unavailable;
  status.textContent = unavailable ? 'Conexão indisponível. Tente novamente ou use o armazenamento local.'
    : error ? 'Não foi possível concluir o login. Tente novamente.'
      : enabled ? '' : 'Login Google disponível na versão conectada do Cheets.';
  retry.onclick = () => location.reload();
  document.documentElement.dataset.appState = 'login';
  return new Promise(resolve => {
    function choose(mode) {
      google.disabled = true; local.disabled = true;
      status.textContent = mode === 'google' ? 'Redirecionando para o Google…' : 'Abrindo suas fichas…';
      document.documentElement.dataset.appState = 'loading';
      resolve(mode);
    }
    google.onclick = () => choose('google'); local.onclick = () => choose('local');
  });
}
