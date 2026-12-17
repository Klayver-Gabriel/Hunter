import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createDefault, createAppearance, type SheetDocument } from '@cheets/core';
import {
  SheetSharesService,
  hash,
  type SheetShareLinkRecord,
  type SheetSharePermission,
  type SheetShareRepositoryPort,
  type SheetSharesOverview
} from '@cheets/backend';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const MEMBER_ID = '22222222-2222-4222-8222-222222222222';
const SHEET_ID = '33333333-3333-4333-8333-333333333333';
const CAMPAIGN_ID = '44444444-4444-4444-8444-444444444444';

function sampleDocument(name = 'Aldric'): SheetDocument {
  const character = createDefault();
  character.info.name = name;
  return { formatVersion: 1, character, sheetAppearance: createAppearance() };
}

function createMemoryShareRepo() {
  const shares = new Map<string, {
    id: string;
    sheetId: string;
    campaignId: string;
    targetUserId: string;
    permission: SheetSharePermission;
  }>();
  const links = new Map<string, SheetShareLinkRecord & { tokenHash: string }>();
  let doc = sampleDocument();
  let revision = 1;

  const repo: SheetShareRepositoryPort = {
    async getOverview(ownerId, sheetId): Promise<SheetSharesOverview | null> {
      if (ownerId !== OWNER_ID || sheetId !== SHEET_ID) return null;
      return {
        sheetId,
        campaignShares: [...shares.values()].map(s => ({
          ...s,
          campaignTitle: 'Mesa Principal',
          targetUserName: 'Jogador',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        })),
        links: [...links.values()]
          .filter(l => !l.revokedAt)
          .map(({ tokenHash: _ignored, ...rest }) => rest),
        campaigns: [{ id: CAMPAIGN_ID, title: 'Mesa Principal', members: [{ id: MEMBER_ID, name: 'Jogador', role: 'member' }] }]
      };
    },
    async upsertCampaignShare(ownerId, input) {
      if (ownerId !== OWNER_ID || input.sheetId !== SHEET_ID || input.campaignId !== CAMPAIGN_ID || input.targetUserId !== MEMBER_ID) {
        return null;
      }
      shares.set(`${input.campaignId}:${input.targetUserId}`, { ...input });
      return {
        ...input,
        campaignTitle: 'Mesa Principal',
        targetUserName: 'Jogador',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
    },
    async revokeCampaignShare(ownerId, sheetId, shareId) {
      if (ownerId !== OWNER_ID || sheetId !== SHEET_ID) return null;
      for (const [k, v] of shares.entries()) {
        if (v.id === shareId) {
          shares.delete(k);
          return { targetUserId: v.targetUserId };
        }
      }
      return null;
    },
    async createLink(ownerId, input) {
      if (ownerId !== OWNER_ID || input.sheetId !== SHEET_ID) return null;
      const record: SheetShareLinkRecord & { tokenHash: string } = {
        id: input.id,
        sheetId: input.sheetId,
        tokenHash: input.tokenHash,
        permission: input.permission,
        label: input.label,
        expiresAt: input.expiresAt,
        revokedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      links.set(input.id, record);
      const { tokenHash: _ignored, ...publicRecord } = record;
      return publicRecord;
    },
    async updateLink(ownerId, sheetId, linkId, patch) {
      if (ownerId !== OWNER_ID || sheetId !== SHEET_ID) return null;
      const existing = links.get(linkId);
      if (!existing || existing.revokedAt) return null;
      if (patch.permission) existing.permission = patch.permission;
      if (patch.label !== undefined) existing.label = patch.label;
      existing.updatedAt = new Date().toISOString();
      const { tokenHash: _ignored, ...publicRecord } = existing;
      return publicRecord;
    },
    async revokeLink(ownerId, sheetId, linkId) {
      if (ownerId !== OWNER_ID || sheetId !== SHEET_ID) return false;
      const existing = links.get(linkId);
      if (!existing || existing.revokedAt) return false;
      existing.revokedAt = new Date().toISOString();
      return true;
    },
    async resolveLink(tokenHash) {
      const link = [...links.values()].find(l => l.tokenHash === tokenHash);
      if (!link) return { status: 'not_found' };
      if (link.revokedAt) return { status: 'revoked' };
      if (link.expiresAt && Date.parse(link.expiresAt) <= Date.now()) return { status: 'expired' };
      return {
        status: 'active',
        permission: link.permission,
        label: link.label,
        expiresAt: link.expiresAt,
        sheet: {
          id: SHEET_ID,
          title: doc.character.info.name || 'Sem título',
          schemaVersion: doc.character.schemaVersion,
          revision,
          systemId: doc.character.systemId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          document: structuredClone(doc),
          fingerprint: 'fp',
          systemProfile: null,
          canEdit: link.permission === 'edit',
          accessMode: 'link'
        }
      };
    },
    async resolveLinkPortrait(tokenHash) {
      const resolved = await repo.resolveLink(tokenHash);
      if (resolved.status !== 'active') return { status: resolved.status };
      return { status: 'active', permission: resolved.permission, photo: null };
    },
    async updateByLink(tokenHash, input) {
      const resolved = await repo.resolveLink(tokenHash);
      if (resolved.status !== 'active') return { status: resolved.status };
      if (resolved.permission !== 'edit') return { status: 'forbidden' };
      if (input.revision !== revision) return { status: 'conflict' };
      doc = input.document;
      revision += 1;
      const refreshed = await repo.resolveLink(tokenHash);
      if (refreshed.status !== 'active') return { status: refreshed.status };
      return { status: 'updated', sheet: refreshed.sheet };
    }
  };

  return { repo, links };
}

test('apenas o dono gerencia compartilhamentos na campanha e links', async () => {
  const { repo } = createMemoryShareRepo();
  const service = new SheetSharesService(repo);

  await assert.rejects(() => service.getOverview(MEMBER_ID, SHEET_ID), { status: 404 });
  await assert.rejects(
    () =>
      service.upsertCampaignShare(OWNER_ID, SHEET_ID, {
        campaignId: CAMPAIGN_ID,
        targetUserId: OWNER_ID,
        permission: 'edit'
      }),
    { status: 400 }
  );

  const granted = await service.upsertCampaignShare(OWNER_ID, SHEET_ID, {
    campaignId: CAMPAIGN_ID,
    targetUserId: MEMBER_ID,
    permission: 'edit'
  });
  assert.equal(granted.permission, 'edit');

  const overview = await service.getOverview(OWNER_ID, SHEET_ID);
  assert.equal(overview.campaignShares.length, 1);

  await service.revokeCampaignShare(OWNER_ID, SHEET_ID, granted.id);
  const after = await service.getOverview(OWNER_ID, SHEET_ID);
  assert.equal(after.campaignShares.length, 0);
});

test('links de visualização funcionam sem login, links de edição exigem login e revogação/expiração bloqueiam', async () => {
  const { repo, links } = createMemoryShareRepo();
  const service = new SheetSharesService(repo);

  const viewLink = await service.createLink(OWNER_ID, SHEET_ID, {
    permission: 'view',
    label: 'Leitura pública'
  });
  assert.ok(viewLink.token.length >= 32);
  assert.equal(links.get(viewLink.id)!.tokenHash, hash(viewLink.token));

  const guestView = await service.getSharedByToken(viewLink.token, false);
  assert.equal(guestView.canEdit, false);
  assert.equal(guestView.accessMode, 'link');
  assert.equal('ownerId' in guestView, false);

  await assert.rejects(
    () =>
      service.updateSharedByToken(viewLink.token, {
        document: sampleDocument('Hack'),
        revision: 1,
        mutation: 'mutation_key_1234567890'
      }),
    { status: 403 }
  );

  const editLink = await service.createLink(OWNER_ID, SHEET_ID, {
    permission: 'edit',
    label: 'Edição da mesa'
  });
  await assert.rejects(() => service.getSharedByToken(editLink.token, false), {
    status: 401,
    code: 'auth_required'
  });

  const authEdit = await service.getSharedByToken(editLink.token, true);
  assert.equal(authEdit.canEdit, true);

  const updated = await service.updateSharedByToken(editLink.token, {
    document: sampleDocument('Aldric Editado'),
    revision: 1,
    mutation: 'mutation_key_1234567890'
  });
  assert.equal(updated.revision, 2);
  assert.equal(updated.title, 'Aldric Editado');

  await assert.rejects(
    () =>
      service.updateSharedByToken(editLink.token, {
        document: sampleDocument('Conflito'),
        revision: 1,
        mutation: 'mutation_key_9999999999'
      }),
    { status: 409 }
  );

  await service.revokeLink(OWNER_ID, SHEET_ID, editLink.id);
  await assert.rejects(() => service.getSharedByToken(editLink.token, true), {
    status: 410,
    code: 'share_revoked'
  });

  links.get(viewLink.id)!.expiresAt = new Date(Date.now() - 1000).toISOString();
  await assert.rejects(() => service.getSharedByToken(viewLink.token, false), {
    status: 410,
    code: 'share_expired'
  });

  await assert.rejects(() => service.getSharedByToken('invalid-token', false), {
    status: 404,
    code: 'share_not_found'
  });
});
