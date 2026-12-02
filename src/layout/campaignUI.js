export function createCampaignUI(host, user) {
  host.innerHTML = `<section class="campaign-section" aria-labelledby="campaign-title">
    <header class="campaign-section__header"><div><span class="sheet-eyebrow">Jogue em grupo</span><h2 id="campaign-title">Campanhas e aventuras</h2><p>Crie uma sala e reúna personagens de diferentes jogadores.</p></div></header>
    <div class="campaign-tools">
      <form id="campaign-create-form" class="campaign-form"><label>Nome da campanha<input name="title" maxlength="120" required placeholder="Ex.: A trilha do eclipse"></label><button class="btn btn--primary" type="submit">Criar campanha</button></form>
      <form id="campaign-join-form" class="campaign-form"><label>Entrar com convite<input name="invite" maxlength="43" required autocomplete="off" placeholder="Cole o código do convite"></label><button class="btn btn--ghost" type="submit">Solicitar entrada</button></form>
    </div>
    <p class="campaign-status" id="campaign-status" role="status" aria-live="polite"></p>
    <div class="campaign-grid" id="campaign-list"></div>
  </section>
  <dialog class="campaign-room" id="campaign-room" aria-labelledby="campaign-room-title">
    <header><div><span class="sheet-eyebrow">Sala da campanha</span><h2 id="campaign-room-title"></h2></div><button type="button" class="sheet-dialog-close" data-campaign-close aria-label="Fechar">×</button></header>
    <section aria-labelledby="campaign-members-title"><h3 id="campaign-members-title">Jogadores</h3><div id="campaign-members" class="campaign-members"></div></section>
    <section aria-labelledby="campaign-characters-title"><h3 id="campaign-characters-title">Personagens</h3><div id="campaign-characters" class="campaign-roster"></div></section>
    <section id="campaign-requests-section" aria-labelledby="campaign-requests-title" hidden><h3 id="campaign-requests-title">Pedidos para entrar</h3><div id="campaign-requests" class="campaign-requests"></div></section>
    <p class="campaign-room-status" id="campaign-room-status" role="status" aria-live="polite"></p>
  </dialog>`;

  const list = host.querySelector('#campaign-list'), status = host.querySelector('#campaign-status');
  const room = host.querySelector('#campaign-room'), roomTitle = host.querySelector('#campaign-room-title');
  const members = host.querySelector('#campaign-members'), characters = host.querySelector('#campaign-characters');
  const requests = host.querySelector('#campaign-requests'), requestsSection = host.querySelector('#campaign-requests-section');
  const roomStatus = host.querySelector('#campaign-room-status');
  const handlers = new Map();
  let data = { campaigns: [], links: [], requests: [] }, activeRoom = null, busy = false;

  function button(label, action, argument, className = 'btn btn--ghost btn--sm') {
    const element = document.createElement('button'); element.type = 'button'; element.className = className; element.textContent = label;
    element.addEventListener('click', () => run(action, argument));
    return element;
  }

  async function run(action, argument) {
    if (busy || !handlers.has(action)) return;
    busy = true; status.textContent = '';
    host.querySelectorAll('button').forEach(control => { control.disabled = true; });
    try {
      const result = await handlers.get(action)(argument);
      if (result?.invite) showInvite(result.campaignId, result.invite);
      if (result?.characters && result?.members) showRoom(result);
      if (result?.message) status.textContent = result.message;
      return result;
    } catch (error) {
      status.textContent = error.message || 'Não foi possível concluir a ação da campanha.';
      return null;
    } finally {
      busy = false;
      host.querySelectorAll('button').forEach(control => { control.disabled = false; });
    }
  }

  function showInvite(campaignId, invite) {
    const card = [...list.children].find(item => item.dataset.campaignId === campaignId);
    if (!card) return;
    let output = card.querySelector('.campaign-invite-output');
    if (!output) {
      output = document.createElement('div'); output.className = 'campaign-invite-output';
      const field = document.createElement('label'); field.textContent = 'Link de convite';
      const input = document.createElement('input'); input.readOnly = true; input.dataset.inviteUrl = '';
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn btn--ghost btn--sm'; copy.textContent = 'Copiar link'; copy.dataset.copyInvite = '';
      field.append(input); output.append(field, copy); card.append(output);
    }
    const url = new URL('/', location.href); url.searchParams.set('campaignInvite', invite);
    output.querySelector('[data-invite-url]').value = url.href;
    output.querySelector('[data-copy-invite]').onclick = async () => {
      const input = output.querySelector('[data-invite-url]');
      try { await navigator.clipboard.writeText(input.value); status.textContent = 'Link copiado. Envie-o aos jogadores.'; }
      catch { input.select(); status.textContent = 'Selecione e copie o link para enviar aos jogadores.'; }
    };
  }

  function renderList() {
    list.replaceChildren();
    for (const campaign of data.campaigns) {
      const card = document.createElement('article'); card.className = 'campaign-card'; card.dataset.campaignId = campaign.id;
      const copy = document.createElement('div'); copy.className = 'campaign-card__copy';
      const title = document.createElement('h3'); title.textContent = campaign.title;
      const meta = document.createElement('p'); meta.textContent = `${campaign.role === 'master' ? 'Mestre' : 'Jogador'} · ${campaign.memberCount} integrante${campaign.memberCount === 1 ? '' : 's'}`;
      copy.append(title, meta);
      const actions = document.createElement('div'); actions.className = 'campaign-card__actions';
      actions.append(button('Abrir sala', 'campaign-open', campaign.id));
      if (campaign.role === 'master') {
        actions.append(button('Novo convite', 'campaign-invite', campaign.id));
        actions.append(button('Encerrar campanha', 'campaign-delete', campaign.id, 'btn btn--ghost btn--sm campaign-delete'));
      } else actions.append(button('Sair da campanha', 'campaign-leave', campaign.id));
      const request = data.requests.find(item => item.campaignId === campaign.id);
      if (request) { const pending = document.createElement('small'); pending.className = 'campaign-card__pending'; pending.textContent = 'Seu pedido de entrada aguarda aprovação.'; copy.append(pending); }
      card.append(copy, actions); list.append(card);
    }
    if (!data.campaigns.length) {
      const empty = document.createElement('p'); empty.className = 'campaign-empty'; empty.textContent = 'Nenhuma campanha ainda. Crie uma sala ou use um convite para entrar.'; list.append(empty);
    }
  }

  function showRoom(campaign) {
    activeRoom = campaign.id; roomTitle.textContent = campaign.title;
    members.replaceChildren();
    for (const member of campaign.members) {
      const row = document.createElement('div'); row.className = 'campaign-member';
      const name = document.createElement('span'); name.textContent = `${member.name}${member.role === 'master' ? ' · Mestre' : ''}`; row.append(name);
      if (campaign.role === 'master' && member.role !== 'master') row.append(button('Remover', 'campaign-remove-member', { campaignId: campaign.id, memberId: member.id }));
      members.append(row);
    }
    characters.replaceChildren();
    for (const character of campaign.characters) {
      const row = document.createElement('article'); row.className = 'campaign-character';
      const text = document.createElement('div'); text.className = 'campaign-character__copy';
      const title = document.createElement('strong'); title.textContent = character.title || 'Sem título';
      const owner = document.createElement('span'); owner.textContent = `${character.ownerName} · ${character.systemTitle || character.systemId || 'Sistema não informado'}`;
      text.append(title, owner); row.append(text, button('Abrir ficha', 'campaign-open-character', character.id));
      if (campaign.role === 'master' || character.ownerId === user?.id) row.append(button('Desvincular', 'campaign-unlink', { campaignId: campaign.id, sheetId: character.id }));
      characters.append(row);
    }
    if (!campaign.characters.length) { const empty = document.createElement('p'); empty.textContent = 'Nenhum personagem vinculado. Use os seletores nos cartões de ficha.'; characters.append(empty); }
    requests.replaceChildren(); requestsSection.hidden = campaign.role !== 'master';
    for (const request of campaign.joinRequests || []) {
      const row = document.createElement('div'); row.className = 'campaign-request';
      const name = document.createElement('span'); name.textContent = request.name;
      row.append(name, button('Aprovar', 'campaign-decide-request', { campaignId: campaign.id, requestId: request.id, decision: 'approve' }),
        button('Recusar', 'campaign-decide-request', { campaignId: campaign.id, requestId: request.id, decision: 'reject' }));
      requests.append(row);
    }
    roomStatus.textContent = campaign.role === 'master' ? 'Como mestre, você pode editar as fichas vinculadas.' : 'As fichas são compartilhadas para consulta; cada dono edita a própria ficha.';
    if (!room.open) room.showModal();
  }

  host.querySelector('#campaign-create-form').addEventListener('submit', event => {
    event.preventDefault(); const input = event.currentTarget.elements.title;
    if (!input.value.trim()) return;
    run('campaign-create', { title: input.value.trim() }).then(result => { if (result) input.value = ''; });
  });
  host.querySelector('#campaign-join-form').addEventListener('submit', event => {
    event.preventDefault(); const input = event.currentTarget.elements.invite;
    if (!input.value.trim()) return;
    run('campaign-join', input.value.trim()).then(result => { if (result) { input.value = ''; status.textContent = result.status === 'member' ? 'Você já participa desta campanha.' : 'Pedido enviado. O mestre precisa aprovar sua entrada.'; } });
  });
  host.querySelector('[data-campaign-close]').addEventListener('click', () => room.close());
  room.addEventListener('close', () => { activeRoom = null; });
  room.addEventListener('click', event => { if (event.target === room) room.close(); });

  return {
    on(action, handler) { handlers.set(action, handler); },
    run,
    setData(next) { data = next || { campaigns: [], links: [], requests: [] }; renderList(); },
    showRoom,
    activeRoom: () => activeRoom,
    closeRoom() { activeRoom = null; if (room.open) room.close(); },
    showInvite
  };
}
