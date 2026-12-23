import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  buildSystemConfigFromSheet,
  calculateCharacter,
  createDefault,
  createAppearance,
  createRemoteSession,
  createSession,
  createStore,
  createThemeManager,
  emptyDocument,
  executeTargetRoll,
  getCalculableComponents,
  legacySystemOverrides,
  migrateDocument,
  resolveTargetRollPlan,
  systemDefaultsFromCharacter,
  uid,
  validateSystemProfile,
  type AppliedModificationSummary,
  type AutosaveStatus,
  type CalculationPreset,
  type CharacterCalculationResult,
  type CriticalEvaluationResult,
  type LocalSession,
  type PromoteToSystemOptions,
  type RecordEntry,
  type RecordViewMode,
  type RecordViewName,
  type RemoteSession,
  type RemoteSessionStatus,
  type RemoteSheetEntry,
  type RollKind,
  type SheetDocument,
  type SheetLoadResult,
  type SheetModification,
  type SheetStore,
  type SystemProfile,
  type TemporalEffect,
  type ThemeDefinition,
  type ThemeManager
} from '@cheets/core';
import { createSheetRepository } from '../infrastructure/sheetRepository.js';
import { createPreferences, type BrowserPreferences } from '../infrastructure/preferences.js';
import { createThemeStorage } from '../infrastructure/themeStorage.js';
import { clearEntryMode, localModeSelected, selectLocalMode } from '../infrastructure/entryMode.js';
import { createLoginRecovery } from '../infrastructure/loginRecovery.js';
import {
  exportJSON,
  exportSystemTemplateJSONFile,
  importJSON,
  readSystemTemplateFile
} from '../infrastructure/jsonFiles.js';
import { importKey, localCandidates, type LocalSheetCandidate } from '../infrastructure/localImport.js';
import {
  ApiError,
  createRemoteApi,
  fetchSharedSheetByToken,
  readRemoteSession,
  type CampaignListResponse,
  type RemoteApiClient,
  type RemoteSessionInfo,
  type SharedSheetListItem,
  type SheetListItem,
  type SheetRollBroadcastEvent
} from '../infrastructure/remoteApi.js';
import { applyThemeToDocument } from '../infrastructure/themeRenderer.js';

export type AppScreenState = 'loading' | 'login' | 'picker' | 'workspace' | 'recovery' | 'error';
export type PageKey =
  | 'guild-card'
  | 'dnd-rules'
  | 'equipment'
  | 'armory'
  | 'library'
  | 'records'
  | 'calculations'
  | 'temporal'
  | 'sheets';

export const PAGE_DESCRIPTIONS: Record<PageKey, string> = {
  sheets: 'Abra suas fichas e escolha onde salvar.',
  'guild-card': 'Identidade, atributos e recursos do seu caçador.',
  'dnd-rules': 'Defesas, resistências e perícias em um só lugar.',
  armory: 'Sua arma, seus ataques e sua evolução em maestria.',
  equipment: 'Monte seu equipamento e acompanhe os bônus ativos.',
  library: 'Suas armas e armaduras, prontas para equipar.',
  records: 'Poderes, magias e anotações da sua jornada.',
  calculations: 'Crie características e gerencie componentes. Edite cálculos diretamente na ficha.',
  temporal: 'Gerencie os efeitos de cada turno, rodada e descanso.'
};

export const EQUIPMENT_PAGES: readonly PageKey[] = ['equipment', 'armory', 'library'];

export interface EntryModalFieldOption {
  value: string;
  label: string;
}

export interface EntryModalField {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'number' | 'photo';
  rows?: number;
  options?: ReadonlyArray<string | EntryModalFieldOption>;
}

export interface EntryModalConfig {
  eyebrow: string;
  entry: Record<string, unknown> | null;
  defaults?: Record<string, unknown> | null;
  fields: EntryModalField[];
  onSave: (data: Record<string, unknown>) => void;
  onDelete?: (() => void) | null;
}

export type RulesDialogConfig =
  | { kind: 'spell'; entry: RecordEntry | null }
  | { kind: 'effect'; effect: TemporalEffect | null };

export interface ComponentEditorState {
  componentId: string;
  createCharacteristic?: { id: string };
}

export interface RecoveryState {
  loaded: SheetLoadResult;
  error: Error;
}

export interface VirtualTableRoll {
  rollId: string;
  sheetId?: string;
  rollerName: string;
  isRemote: boolean;
  characterName: string;
  targetId: string;
  targetLabel: string;
  rollKind?: RollKind;
  formula: string;
  dice: Array<{ sides: number; value: number; sign: 1 | -1; kept?: boolean; sourceLabel?: string }>;
  modifier: number;
  modifierLabel: string;
  appliedModifications?: AppliedModificationSummary[];
  critical?: CriticalEvaluationResult;
  total: number;
  timestamp: string;
}

export interface PendingContextualRoll {
  targetId: string;
  targetLabel: string;
  contextualMods: SheetModification[];
}

export type SaveIndicatorStatus = AutosaveStatus | RemoteSessionStatus;

export interface AppContextValue {
  screen: AppScreenState;
  mode: 'local' | 'remote';
  account: RemoteSessionInfo;
  loginMessage: string;
  loginError: boolean;
  remoteLocked: boolean;
  readOnly: boolean;
  saveStatus: SaveIndicatorStatus;
  colorScheme: 'dark' | 'light';
  themeStatus: string;
  activePage: PageKey;
  navCollapsed: boolean;
  removingComponents: boolean;
  recordViews: Record<RecordViewName, RecordViewMode>;
  recordViewStatus: string;
  activeRecordTab: RecordViewName;
  pageTitleOverride: string | null;
  pageDescriptionOverride: string | null;
  cloudFeedback: string;
  pickerFeedback: string;
  remoteSheets: SheetListItem[];
  sharedSheets: SharedSheetListItem[];
  remoteSystems: SystemProfile[];
  remoteCampaigns: CampaignListResponse;
  currentRemoteEntry: RemoteSheetEntry | null;
  isSheetOwner: boolean;
  shareAccessNote: string;
  rollFeed: VirtualTableRoll[];
  recovery: RecoveryState | null;

  store: SheetStore;
  document: SheetDocument;
  calculated: CharacterCalculationResult;
  calculableIds: Set<string>;
  themeManager: ThemeManager;
  activeTheme: ThemeDefinition;
  preferences: BrowserPreferences;
  remoteApi: RemoteApiClient | null;

  entryModal: EntryModalConfig | null;
  componentEditor: ComponentEditorState | null;
  nameEditorOpen: boolean;
  skillTemplateOpen: boolean;
  sheetShareOpen: boolean;
  portraitEditorOpen: boolean;
  rulesDialog: RulesDialogConfig | null;
  themeEditorOpen: { open: boolean; initialTab?: string };
  themeGalleryOpen: { open: boolean; shareToken?: string | null };
  localImportModal: LocalSheetCandidate[] | null;
  pendingContextualRoll: PendingContextualRoll | null;

  chooseGoogleLogin(): void;
  chooseLocalMode(): void;
  selectPage(key: PageKey, options?: { focus?: boolean; push?: boolean }): void;
  setActiveRecordTab(tab: RecordViewName): void;
  setRecordView(tab: RecordViewName, mode: RecordViewMode): void;
  setPageHeadingOverride(title: string | null, description: string | null): void;
  toggleNavCollapsed(): void;
  toggleRemovingComponents(): void;
  toggleLightDark(): void;

  openEntryModal(config: EntryModalConfig): void;
  closeEntryModal(): void;
  openComponentEditor(componentId: string, createCharacteristic?: { id: string }): void;
  createCharacteristic(): void;
  closeComponentEditor(): void;
  setNameEditorOpen(open: boolean): void;
  setSkillTemplateOpen(open: boolean): void;
  setSheetShareOpen(open: boolean): void;
  setPortraitEditorOpen(open: boolean): void;
  rollTarget(targetId: string, targetLabel: string, selectedModificationIds?: string[]): void;
  closeContextualRoll(): void;
  dismissRoll(rollId: string): void;
  clearRollFeed(): void;
  openSpellDialog(entry: RecordEntry | null): void;
  openEffectDialog(effect: TemporalEffect | null): void;
  closeRulesDialog(): void;
  openThemeEditor(tab?: string): void;
  closeThemeEditor(): void;
  openThemeGallery(shareToken?: string | null): void;
  closeThemeGallery(): void;
  closeLocalImportModal(): void;

  setCloudFeedback(msg: string): void;
  setPickerFeedback(msg: string): void;
  showPicker(): Promise<void>;
  refreshRemote(): Promise<SheetListItem[]>;
  openRemoteSheet(id: string): Promise<void>;
  createNewSheet(systemId?: string): Promise<void>;
  saveRemoteSheet(): Promise<void>;
  saveRemoteCopy(): Promise<void>;
  deleteRemoteSheet(): Promise<void>;
  exportCurrentSheet(): void;
  importSheetFile(file: File): Promise<boolean>;
  startLocalMigration(): Promise<void>;
  confirmLocalMigration(selected: LocalSheetCandidate[]): Promise<void>;
  reloginWithRecovery(): Promise<void>;
  returnToLogin(): void;
  logoutAccount(): Promise<void>;
  recoverLocalSheet(candidate: unknown): void;

  changeSheetSystem(sheetId: string, systemId: string): Promise<{ message: string }>;
  createSystemProfile(input: { title: string; config: SystemProfile['config'] }): Promise<void>;
  saveSystemProfile(profile: SystemProfile): Promise<void>;
  duplicateSystemProfile(profile: SystemProfile): Promise<void>;
  deleteSystemProfile(profile: SystemProfile): Promise<void>;
  promoteSheetToSystem(input: {
    targetSystemId?: string;
    newSystemTitle?: string;
    options?: PromoteToSystemOptions;
  }): Promise<{ title: string; mode: 'updated' | 'created' }>;
  exportCurrentSheetAsSystemTemplate(title?: string, options?: PromoteToSystemOptions): void;
  exportSystemProfileFile(profile: SystemProfile): void;
  importSystemProfileFile(file: File): Promise<{ title: string }>;
  syncPresetsToSystem(presets: CalculationPreset[]): Promise<{ synced: boolean; systemTitle?: string }>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

function pageFromHash(hashValue: string): PageKey {
  const key = hashValue.replace(/^#/, '');
  const validPages: PageKey[] = [
    'guild-card',
    'dnd-rules',
    'equipment',
    'armory',
    'library',
    'records',
    'calculations',
    'temporal',
    'sheets'
  ];
  if (validPages.includes(key as PageKey)) return key as PageKey;
  if (key === 'resource-stack' || key === 'attributes' || key === 'resources' || key === 'characteristics-panel') {
    return 'guild-card';
  }
  return 'guild-card';
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const preferencesRef = useRef<BrowserPreferences | null>(null);
  if (!preferencesRef.current) {
    preferencesRef.current = createPreferences(() => localStorage);
  }
  const preferences = preferencesRef.current;

  const initialPrefs = useMemo(() => preferences.load(), [preferences]);

  const themeManagerRef = useRef<ThemeManager | null>(null);
  if (!themeManagerRef.current) {
    themeManagerRef.current = createThemeManager({
      storage: createThemeStorage(() => localStorage)
    });
  }
  const themeManager = themeManagerRef.current;

  const defaultStoreRef = useRef<SheetStore | null>(null);
  if (!defaultStoreRef.current) {
    defaultStoreRef.current = createStore({
      formatVersion: 1,
      character: createDefault(),
      sheetAppearance: createAppearance()
    });
  }

  const [store, setStore] = useState<SheetStore>(defaultStoreRef.current);
  const [doc, setDoc] = useState<SheetDocument>(() => defaultStoreRef.current!.getDocument());
  const [activeTheme, setActiveTheme] = useState<ThemeDefinition>(() => themeManager.getActiveTheme());

  const [screen, setScreen] = useState<AppScreenState>('loading');
  const [mode, setMode] = useState<'local' | 'remote'>('local');
  const [account, setAccount] = useState<RemoteSessionInfo>({ enabled: false, user: null });
  const [loginMessage, setLoginMessage] = useState('Verificando sua sessão…');
  const [loginError, setLoginError] = useState(false);
  const [remoteLocked, setRemoteLocked] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveIndicatorStatus>('saved');
  const [colorScheme, setColorScheme] = useState<'dark' | 'light'>(() => {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
    if (initialPrefs.value.theme === 'light' || initialPrefs.value.theme === 'dark') return initialPrefs.value.theme;
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  });
  const [themeStatus, setThemeStatus] = useState('');
  const [activePage, setActivePage] = useState<PageKey>(() => pageFromHash(window.location.hash));
  const [navCollapsed, setNavCollapsed] = useState<boolean>(initialPrefs.value.navCollapsed);
  const [removingComponents, setRemovingComponents] = useState(false);
  const [recordViews, setRecordViews] = useState<Record<RecordViewName, RecordViewMode>>(
    initialPrefs.value.recordViews
  );
  const [recordViewStatus, setRecordViewStatus] = useState(
    initialPrefs.ok ? '' : 'Preferências indisponíveis; as listas serão exibidas em grade.'
  );
  const [activeRecordTab, setActiveRecordTab] = useState<RecordViewName>('powers');
  const [pageTitleOverride, setPageTitleOverride] = useState<string | null>(null);
  const [pageDescriptionOverride, setPageDescriptionOverride] = useState<string | null>(null);
  const [cloudFeedback, setCloudFeedback] = useState('');
  const [pickerFeedback, setPickerFeedback] = useState('');
  const [remoteSheets, setRemoteSheets] = useState<SheetListItem[]>([]);
  const [sharedSheets, setSharedSheets] = useState<SharedSheetListItem[]>([]);
  const [remoteSystems, setRemoteSystems] = useState<SystemProfile[]>([]);
  const [remoteCampaigns, setRemoteCampaigns] = useState<CampaignListResponse>({
    campaigns: [],
    links: [],
    requests: []
  });
  const [currentRemoteEntry, setCurrentRemoteEntry] = useState<RemoteSheetEntry | null>(null);
  const [shareAccessNote, setShareAccessNote] = useState('');
  const [sheetShareOpen, setSheetShareOpen] = useState(false);
  const [rollFeed, setRollFeed] = useState<VirtualTableRoll[]>([]);
  const [pendingContextualRoll, setPendingContextualRoll] = useState<PendingContextualRoll | null>(null);
  const [recovery, setRecovery] = useState<RecoveryState | null>(null);

  const [entryModal, setEntryModal] = useState<EntryModalConfig | null>(null);
  const [componentEditor, setComponentEditor] = useState<ComponentEditorState | null>(null);
  const [nameEditorOpen, setNameEditorOpen] = useState(false);
  const [skillTemplateOpen, setSkillTemplateOpen] = useState(false);
  const [portraitEditorOpen, setPortraitEditorOpen] = useState(false);
  const [rulesDialog, setRulesDialog] = useState<RulesDialogConfig | null>(null);
  const [themeEditorOpen, setThemeEditorOpen] = useState<{ open: boolean; initialTab?: string }>({ open: false });
  const [themeGalleryOpen, setThemeGalleryOpen] = useState<{ open: boolean; shareToken?: string | null }>({
    open: false
  });
  const [localImportModal, setLocalImportModal] = useState<LocalSheetCandidate[] | null>(null);

  const localSessionRef = useRef<LocalSession | null>(null);
  const remoteSessionRef = useRef<RemoteSession | null>(null);
  const remoteApiRef = useRef<RemoteApiClient | null>(null);
  const pendingSystemAssocRef = useRef<
    Map<string, { systemId: string; input: { document: SheetDocument; revision: number; mutation: string } }>
  >(new Map());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const remoteSystemsRef = useRef<SystemProfile[]>([]);
  const accountRef = useRef<RemoteSessionInfo>(account);
  accountRef.current = account;
  remoteSystemsRef.current = remoteSystems;

  // Keep <html> data attributes in sync
  useEffect(() => {
    document.documentElement.dataset.appState =
      screen === 'recovery' ? 'workspace' : screen;
  }, [screen]);

  useEffect(() => {
    document.documentElement.dataset.activePage = activePage;
  }, [activePage]);

  useEffect(() => {
    document.documentElement.classList.toggle('remote-locked', remoteLocked);
  }, [remoteLocked]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 721px)');
    const sync = () => {
      document.documentElement.dataset.navCollapsed = String(navCollapsed && mq.matches);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [navCollapsed]);

  // Subscribe to active store
  useEffect(() => {
    setDoc(store.getDocument());
    return store.subscribe(() => {
      setDoc(store.getDocument());
    });
  }, [store]);

  // Subscribe to ThemeManager
  useEffect(() => {
    const initial = themeManager.getActiveTheme();
    applyThemeToDocument(initial, { syncBaseTheme: initial.id !== 'preset_codex' });
    setColorScheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    return themeManager.subscribe((theme, reason) => {
      setActiveTheme(theme);
      const syncBaseTheme = ['apply', 'save', 'preview', 'default', 'hydrate'].includes(reason);
      applyThemeToDocument(theme, { syncBaseTheme });
      setColorScheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    });
  }, [themeManager]);

  // Redirect active page if its section becomes hidden
  useEffect(() => {
    if (activePage === 'guild-card' || activePage === 'calculations' || activePage === 'sheets') return;
    const isHidden = (key: PageKey) => Boolean(doc.sheetAppearance.components[`section:${key}`]?.hidden);
    if (!isHidden(activePage)) return;
    const fallback: PageKey = EQUIPMENT_PAGES.includes(activePage)
      ? EQUIPMENT_PAGES.find(k => !isHidden(k)) ?? 'guild-card'
      : 'guild-card';
    setActivePage(fallback);
    window.history.replaceState(null, '', `#${fallback}`);
  }, [activePage, doc.sheetAppearance]);

  const calculated = useMemo(() => calculateCharacter(doc.character), [doc.character]);
  const calculableIds = useMemo(() => {
    const list = getCalculableComponents(doc);
    return new Set(list.flatMap(c => [c.id, c.labelId, ...c.aliases]));
  }, [doc]);

  const selectPage = useCallback(
    (key: PageKey, { focus = false, push = false }: { focus?: boolean; push?: boolean } = {}) => {
      setActivePage(prev => {
        if (push && key !== prev) {
          window.history.pushState(null, '', `#${key}`);
        }
        return key;
      });
      if (key !== 'records') {
        setPageTitleOverride(null);
        setPageDescriptionOverride(null);
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      if (focus) {
        requestAnimationFrame(() => {
          document.getElementById('page-title')?.focus({ preventScroll: true });
        });
      }
    },
    []
  );

  // Sync URL hash changes
  useEffect(() => {
    const onHash = () => {
      const next = pageFromHash(window.location.hash);
      selectPage(next, { focus: true });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [selectPage]);

  const lockPrivate = useCallback(() => {
    remoteApiRef.current?.cancelPending();
    setEntryModal(null);
    setComponentEditor(null);
    setNameEditorOpen(false);
    setRemoteSheets([]);
    setSharedSheets([]);
    setRemoteSystems([]);
    setRemoteCampaigns({ campaigns: [], links: [], requests: [] });
    setSheetShareOpen(false);
    setRemoteLocked(true);
    setScreen('workspace');
    setActivePage('sheets');
  }, []);

  const refreshRemote = useCallback(async (): Promise<SheetListItem[]> => {
    const api = remoteApiRef.current;
    const session = remoteSessionRef.current;
    if (!api || !session) return [];
    const [nextSystems, entries, sharedEntries, campaignData] = await Promise.all([
      api.listSystems(),
      api.list(),
      api.listSharedSheets().catch(() => []),
      api.listCampaigns().catch(() => ({ campaigns: [], links: [], requests: [] }))
    ]);
    setRemoteSystems(nextSystems);
    remoteSystemsRef.current = nextSystems;
    session.setSystems(nextSystems);
    setRemoteSheets(entries);
    setSharedSheets(sharedEntries);
    setRemoteCampaigns(campaignData);
    return entries;
  }, []);

  const startLocalWorkspace = useCallback(() => {
    setMode('local');
    const repository = createSheetRepository(() => localStorage);
    const session = createSession({
      repository,
      migrate: migrateDocument,
      onStatus: status => setSaveStatus(status)
    });
    if (!session.ok) {
      setRecovery({ loaded: session.loaded, error: session.error });
      setSaveStatus('error');
      setScreen('recovery');
      return;
    }
    localSessionRef.current = session;
    setStore(session.store);
    setDoc(session.store.getDocument());
    themeManager.setRemote(null);
    themeManager.setCurrentSheet(session.store.getState().id);
    setScreen('workspace');

    try {
      const pendingShare = sessionStorage.getItem('cheets:pending-theme-share');
      sessionStorage.removeItem('cheets:pending-theme-share');
      if (pendingShare) setThemeGalleryOpen({ open: true, shareToken: pendingShare });
    } catch {
      /* ignore */
    }
  }, [themeManager]);

  const startRemoteWorkspace = useCallback(
    async (acc: RemoteSessionInfo) => {
      if (!acc.user || !acc.csrf) return;
      setMode('remote');
      setLoginMessage('Abrindo suas fichas…');
      const api = createRemoteApi({ user: acc.user, csrf: acc.csrf });
      remoteApiRef.current = api;

      let systemProfiles: SystemProfile[] = [];
      let initialSheets: SheetListItem[] = [];
      let initialShared: SharedSheetListItem[] = [];
      let initialCampaigns: CampaignListResponse = { campaigns: [], links: [], requests: [] };
      try {
        const [sysRes, sheetsRes, sharedRes, campRes] = await Promise.all([
          api.listSystems(),
          api.list(),
          api.listSharedSheets().catch(() => []),
          api.listCampaigns().catch(() => ({ campaigns: [], links: [], requests: [] }))
        ]);
        systemProfiles = sysRes;
        initialSheets = sheetsRes;
        initialShared = sharedRes;
        initialCampaigns = campRes;
      } catch (error) {
        setPickerFeedback(error instanceof Error ? error.message : 'Falha ao carregar fichas.');
      }
      setRemoteSystems(systemProfiles);
      setSharedSheets(initialShared);
      remoteSystemsRef.current = systemProfiles;
      setRemoteSheets(initialSheets);
      setRemoteCampaigns(initialCampaigns);

      const session = createRemoteSession({
        api,
        migrate: migrateDocument,
        systems: systemProfiles,
        onStatus: (status, error) => {
          setSaveStatus(status);
          setCurrentRemoteEntry(session.getEntry());
          if ((error as { code?: string } | null)?.code === 'account_changed') lockPrivate();
        }
      });
      remoteSessionRef.current = session;
      setStore(session.store);
      setDoc(session.store.getDocument());

      themeManager.setRemote(api, acc.user.name);
      void themeManager.hydrateRemote().catch(() => {});

      const syncLiveState = async (event?: { type?: string; id?: string; revision?: number }) => {
        await refreshRemote();
        const entry = session.getEntry();
        if (!entry) return;
        if (
          event?.type === 'sheet.updated' &&
          event.id === entry.id &&
          typeof event.revision === 'number' &&
          entry.revision >= event.revision
        ) {
          return;
        }
        if (
          !event ||
          event.type === 'campaign.changed' ||
          event.type === 'campaign.deleted' ||
          (event.id === entry.id && (event.type === 'sheet.updated' || event.type === 'sheet.deleted'))
        ) {
          const result = await session.refreshOpen();
          if (result.revoked) {
            setReadOnly(false);
            setScreen('picker');
            setPickerFeedback('O acesso compartilhado terminou. A ficha não está mais disponível nesta sala.');
          } else if (result.updated) {
            setReadOnly(!result.entry?.canEdit);
          }
        }
      };

      api.subscribeEvents(
        event => {
          if (event.type === 'sheet.rolled' && event.payload && typeof event.payload === 'object') {
            const p = event.payload as SheetRollBroadcastEvent;
            if (p.rollId && Array.isArray(p.dice)) {
              setRollFeed(prev => {
                if (prev.some(item => item.rollId === p.rollId)) return prev;
                const incoming: VirtualTableRoll = {
                  rollId: p.rollId,
                  sheetId: p.sheetId,
                  rollerName: p.rollerName || 'Jogador',
                  isRemote: p.rollerId !== acc.user?.id,
                  characterName: p.characterName || 'Personagem',
                  targetId: p.targetId,
                  targetLabel: p.targetLabel,
                  ...(p.rollKind ? { rollKind: p.rollKind } : {}),
                  formula: p.formula,
                  dice: p.dice,
                  modifier: p.modifier,
                  modifierLabel: p.modifierLabel,
                  ...(p.appliedModifications
                    ? {
                        appliedModifications: p.appliedModifications.map(m => ({
                          ...m,
                          applyMode: 'auto' as const
                        }))
                      }
                    : {}),
                  ...(p.critical ? { critical: p.critical } : {}),
                  total: p.total,
                  timestamp: p.timestamp
                };
                return [incoming, ...prev].slice(0, 8);
              });
            }
            return;
          }
          syncLiveState(event).catch(() => {});
        },
        () => {
          syncLiveState().catch(() => {});
        },
        () => {
          session.pause();
          lockPrivate();
        }
      );

      if (typeof BroadcastChannel === 'function') {
        const ch = new BroadcastChannel('hunter-account');
        channelRef.current = ch;
        ch.onmessage = event => {
          if (event.data?.type !== 'logout' || event.data.owner !== acc.user?.id) return;
          session.pause();
          lockPrivate();
          setCloudFeedback(
            'A conta saiu em outra aba. A ficha está oculta. Entre na mesma conta para recuperar ou exportar a edição.'
          );
        };
      }

      setSaveStatus('empty');
      const loginRecovery = createLoginRecovery();
      let recovered = false;
      try {
        const checkpoint = loginRecovery.load(acc.user.id);
        if (checkpoint) {
          session.restore(checkpoint);
          loginRecovery.clear(acc.user.id);
          if (session.getStatus() !== 'conflict') await session.retry();
          setCloudFeedback('Sua edição foi recuperada na mesma conta.');
          setCurrentRemoteEntry(session.getEntry());
          recovered = true;
        }
      } catch (error) {
        setCloudFeedback(error instanceof Error ? error.message : String(error));
      }

      try {
        if (recovered) await refreshRemote();
        let pendingInvite: string | null = null;
        try {
          pendingInvite = sessionStorage.getItem('cheets:pending-campaign-invite');
        } catch {
          pendingInvite = null;
        }
        if (pendingInvite) {
          try {
            const result = await api.requestCampaignJoin(pendingInvite);
            try {
              sessionStorage.removeItem('cheets:pending-campaign-invite');
            } catch {
              /* ignore */
            }
            await refreshRemote();
            setPickerFeedback(
              result.status === 'member'
                ? 'Você já participa desta campanha.'
                : 'Pedido de entrada enviado ao mestre.'
            );
          } catch (error) {
            const err = error as { status?: number; message?: string };
            if (err.status === 400 || err.status === 404) {
              try {
                sessionStorage.removeItem('cheets:pending-campaign-invite');
              } catch {
                /* ignore */
              }
            }
            setPickerFeedback(err.message || 'Erro no convite.');
          }
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        setCloudFeedback(msg);
        setPickerFeedback(msg);
      }

      let openedSharedLink = false;
      try {
        const pendingSheetShare = sessionStorage.getItem('cheets:pending-sheet-share');
        if (pendingSheetShare) {
          sessionStorage.removeItem('cheets:pending-sheet-share');
          try {
            const entry = await session.openSharedLink(pendingSheetShare);
            setCurrentRemoteEntry(entry);
            setReadOnly(!entry.canEdit);
            setShareAccessNote(
              entry.canEdit
                ? 'Ficha compartilhada por link (edição liberada).'
                : 'Ficha compartilhada por link (somente visualização).'
            );
            themeManager.setCurrentSheet(entry.id || session.store.getState().id);
            openedSharedLink = true;
          } catch (error) {
            setPickerFeedback(
              error instanceof Error
                ? error.message
                : 'Não foi possível abrir o link de compartilhamento.'
            );
          }
        }
      } catch {
        /* ignore */
      }

      if (recovered || openedSharedLink) {
        setScreen('workspace');
        setActivePage('guild-card');
      } else {
        setScreen('picker');
      }

      try {
        const pendingShare = sessionStorage.getItem('cheets:pending-theme-share');
        sessionStorage.removeItem('cheets:pending-theme-share');
        if (pendingShare) setThemeGalleryOpen({ open: true, shareToken: pendingShare });
      } catch {
        /* ignore */
      }
    },
    [lockPrivate, refreshRemote, themeManager]
  );

  // Initial boot effect
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      const url = new URL(window.location.href);
      const inviteToken = url.searchParams.get('campaignInvite');
      const shareToken = url.searchParams.get('themeShare');
      const sheetShareToken = url.searchParams.get('sheetShare');
      if (inviteToken && /^[A-Za-z0-9_-]{43}$/.test(inviteToken)) {
        try {
          sessionStorage.setItem('cheets:pending-campaign-invite', inviteToken);
          url.searchParams.delete('campaignInvite');
          window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        } catch {
          /* ignore */
        }
      }
      if (shareToken && /^[A-Za-z0-9_-]{16,64}$/.test(shareToken)) {
        try {
          sessionStorage.setItem('cheets:pending-theme-share', shareToken);
          url.searchParams.delete('themeShare');
          window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        } catch {
          /* ignore */
        }
      }
      if (sheetShareToken !== null) {
        try {
          sessionStorage.setItem('cheets:pending-sheet-share', sheetShareToken);
          url.searchParams.delete('sheetShare');
          window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        } catch {
          /* ignore */
        }
      }

      let acc: RemoteSessionInfo;
      try {
        acc = await readRemoteSession();
      } catch {
        acc = { enabled: true, user: null, unavailable: true };
      }
      if (cancelled) return;

      const authParam = url.searchParams.get('auth');
      if (authParam) {
        url.searchParams.delete('auth');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }

      setAccount(acc);

      if (acc.user) {
        clearEntryMode();
        await startRemoteWorkspace(acc);
        return;
      }

      let pendingGuestSheetShare: string | null;
      try {
        pendingGuestSheetShare = sessionStorage.getItem('cheets:pending-sheet-share');
      } catch {
        pendingGuestSheetShare = null;
      }
      if (pendingGuestSheetShare !== null) {
        try {
          const entry = await fetchSharedSheetByToken(pendingGuestSheetShare);
          if (cancelled) return;
          try {
            sessionStorage.removeItem('cheets:pending-sheet-share');
          } catch {
            /* ignore */
          }
          const guestStore = createStore(migrateDocument(entry.document, { allowRuntimeErrors: true }));
          if (entry.systemProfile) guestStore.setSystemProfiles([entry.systemProfile]);
          setMode('remote');
          setStore(guestStore);
          setDoc(guestStore.getDocument());
          setCurrentRemoteEntry(entry);
          setReadOnly(true);
          setShareAccessNote('Ficha compartilhada por link (somente visualização).');
          setSaveStatus('saved');
          setScreen('workspace');
          setActivePage('guild-card');
          return;
        } catch (error) {
          if (cancelled) return;
          const apiErr = error instanceof ApiError ? error : null;
          if (apiErr?.status === 401 || apiErr?.code === 'auth_required') {
            setLoginError(false);
            setLoginMessage(
              apiErr.message || 'Faça login na sua conta para abrir e editar esta ficha compartilhada.'
            );
            setScreen('login');
            return;
          }
          try {
            sessionStorage.removeItem('cheets:pending-sheet-share');
          } catch {
            /* ignore */
          }
          setLoginError(true);
          setLoginMessage(
            error instanceof Error
              ? error.message
              : 'Link de compartilhamento inválido, expirado ou revogado.'
          );
          setScreen('login');
          return;
        }
      }

      if (!localModeSelected() || authParam || acc.unavailable) {
        setLoginError(Boolean(authParam));
        setLoginMessage(
          acc.unavailable
            ? 'Conexão indisponível. Tente novamente ou use o armazenamento local.'
            : authParam
              ? 'Não foi possível concluir o login. Tente novamente.'
              : acc.enabled
                ? ''
                : 'Login Google disponível na versão conectada do Cheets.'
        );
        setScreen('login');
        return;
      }

      startLocalWorkspace();
    }

    boot().catch(() => {
      if (cancelled) return;
      setLoginMessage('Não foi possível abrir o Cheets. Recarregue a página para tentar novamente.');
      setScreen('error');
      setSaveStatus('error');
    });

    return () => {
      cancelled = true;
    };
  }, [startLocalWorkspace, startRemoteWorkspace]);

  // Global lifecycle listeners (visibilitychange, beforeunload, focus)
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        localSessionRef.current?.flush();
        remoteSessionRef.current?.flush().catch(() => {});
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (remoteSessionRef.current?.hasPending()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    const onFocus = async () => {
      const acc = accountRef.current;
      const session = remoteSessionRef.current;
      const api = remoteApiRef.current;
      if (!acc.user || !session || !api) return;
      try {
        const next = await readRemoteSession();
        if (next.user?.id !== acc.user.id) {
          session.pause();
          setEntryModal(null);
          if (next.user) lockPrivate();
        } else {
          api.renew(next);
          if (document.documentElement.dataset.appState === 'picker') await refreshRemote();
        }
      } catch {
        /* retry on next request */
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('focus', onFocus);
    };
  }, [lockPrivate, refreshRemote]);

  const chooseGoogleLogin = useCallback(() => {
    setLoginMessage('Redirecionando para o Google…');
    setScreen('loading');
    clearEntryMode();
    window.location.assign('/auth/google');
  }, []);

  const chooseLocalMode = useCallback(() => {
    setLoginMessage('Abrindo suas fichas…');
    setScreen('loading');
    selectLocalMode();
    startLocalWorkspace();
  }, [startLocalWorkspace]);

  const setRecordView = useCallback(
    (tab: RecordViewName, nextMode: RecordViewMode) => {
      setRecordViews(prev => ({ ...prev, [tab]: nextMode }));
      const result = preferences.saveRecordView(tab, nextMode);
      setRecordViewStatus(
        result.ok ? '' : 'Visualização alterada, mas não foi possível salvar a preferência.'
      );
    },
    [preferences]
  );

  const toggleNavCollapsed = useCallback(() => {
    setNavCollapsed(prev => {
      const next = !prev;
      preferences.saveNavigationCollapsed(next);
      return next;
    });
  }, [preferences]);

  const toggleLightDark = useCallback(() => {
    const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    const next: 'light' | 'dark' = current === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    setColorScheme(next);
    const saved = preferences.save(next);
    setThemeStatus(saved.ok ? '' : 'Tema alterado, mas não foi possível salvar a preferência.');
  }, [preferences]);

  const showPicker = useCallback(async () => {
    if (remoteSessionRef.current) {
      await remoteSessionRef.current.flush();
      await refreshRemote();
      setShareAccessNote('');
      setScreen('picker');
    } else if (!accountRef.current.user) {
      setShareAccessNote('');
      setReadOnly(false);
      setCurrentRemoteEntry(null);
      setScreen('login');
    }
  }, [refreshRemote]);

  const openRemoteSheet = useCallback(
    async (id: string) => {
      const session = remoteSessionRef.current;
      if (!session) return;
      await session.open(id);
      const entry = session.getEntry();
      setCurrentRemoteEntry(entry);
      const isReadOnly = !(entry?.canEdit ?? true);
      setReadOnly(isReadOnly);
      const isOwner = Boolean(entry?.ownerId && accountRef.current.user?.id === entry.ownerId);
      setShareAccessNote(
        isOwner
          ? ''
          : isReadOnly
            ? 'Ficha compartilhada para consulta (somente visualização).'
            : 'Ficha compartilhada com permissão de edição.'
      );
      themeManager.setCurrentSheet(entry?.id || session.store.getState().id);
      setScreen('workspace');
      selectPage('guild-card', { focus: true, push: true });
      void refreshRemote().catch(() => {});
    },
    [refreshRemote, selectPage, themeManager]
  );

  const createNewSheet = useCallback(
    async (systemId?: string) => {
      if (mode === 'local') {
        if (!window.confirm('Criar uma nova ficha? A ficha atual será preservada em backup.')) return;
        localSessionRef.current?.newSheet();
        themeManager.setCurrentSheet(store.getState().id);
        selectPage('guild-card', { focus: true, push: true });
        return;
      }
      const session = remoteSessionRef.current;
      if (!session) return;
      const systems = remoteSystemsRef.current;
      const profile =
        systems.find(item => item.id === (systemId || store.getState().systemId)) || systems[0];
      if (!profile) return;
      await session.create(emptyDocument(profile.id, profile));
      const entry = session.getEntry();
      setCurrentRemoteEntry(entry);
      setReadOnly(false);
      themeManager.setCurrentSheet(entry?.id || session.store.getState().id);
      await refreshRemote();
      setScreen('workspace');
      selectPage('guild-card', { focus: true, push: true });
    },
    [mode, refreshRemote, selectPage, store, themeManager]
  );

  const saveRemoteSheet = useCallback(async () => {
    const session = remoteSessionRef.current;
    if (!session) return;
    const previousEntry = session.getEntry();
    await session.retry();
    if (!session.getEntry() && !previousEntry) {
      await session.create(store.getPersistentDocument());
    }
    setCurrentRemoteEntry(session.getEntry());
    setCloudFeedback(
      session.getEntry()
        ? 'Ficha salva na sua conta.'
        : 'Exclusão da ficha confirmada na sua conta.'
    );
    await refreshRemote();
  }, [refreshRemote, store]);

  const saveRemoteCopy = useCallback(async () => {
    const session = remoteSessionRef.current;
    if (!session) return;
    await session.saveCopy();
    setCurrentRemoteEntry(session.getEntry());
    setReadOnly(false);
    setCloudFeedback('Cópia confirmada no armazenamento remoto.');
    await refreshRemote();
  }, [refreshRemote]);

  const deleteRemoteSheet = useCallback(async () => {
    const session = remoteSessionRef.current;
    const entry = session?.getEntry();
    if (!session || !entry) return;
    if (
      !window.confirm(
        `Excluir a ficha “${entry.title || 'Sem título'}” da sua conta? Ela sairá da lista; a recuperação exige o administrador do banco.`
      )
    ) {
      return;
    }
    await session.remove();
    setCurrentRemoteEntry(session.getEntry());
    await refreshRemote();
  }, [refreshRemote]);

  const exportCurrentSheet = useCallback(() => {
    if (mode === 'remote') {
      const profile =
        store.getSystemProfiles().find(item => item.id === store.getState().systemId) || null;
      exportJSON(store.getPersistentDocument(), profile);
    } else {
      exportJSON(store.getDocument());
    }
  }, [mode, store]);

  const importSheetFile = useCallback(
    async (file: File): Promise<boolean> => {
      if (mode === 'local') {
        localSessionRef.current?.replace(await importJSON(file));
        themeManager.setCurrentSheet(store.getState().id);
        selectPage('guild-card', { focus: true, push: true });
        return true;
      }
      const session = remoteSessionRef.current;
      const api = remoteApiRef.current;
      const user = accountRef.current.user;
      if (!session || !api || !user) return false;
      if (file.size > 1_000_000) throw new Error('Arquivo excede 1 MB.');
      const raw = (await importJSON(file)) as Record<string, unknown>;
      const migratedDoc = migrateDocument(raw, { allowRuntimeErrors: true });
      const bundle = raw.systemBundle ? validateSystemProfile(raw.systemBundle) : null;
      if (
        !window.confirm(
          `Importar “${migratedDoc.character.info.name || 'Sem título'}” para a conta de ${user.name}?`
        )
      ) {
        return false;
      }
      const activeTable = migratedDoc.character.skillTables.activeId;
      const currentOverrides = (migratedDoc.character.systemOverrides || {}) as Record<string, unknown>;
      const hasPersonalOverrides = Boolean(
        currentOverrides.skills ||
          Object.values((currentOverrides.skillsBySystem as Record<string, unknown[]>) || {}).some(
            rows => rows.length
          ) ||
          Object.keys((currentOverrides.calculations as Record<string, unknown>) || {}).length ||
          Object.values((currentOverrides.profiles as Record<string, Record<string, unknown>>) || {}).some(
            p =>
              (p.skills as unknown[] | undefined)?.length ||
              Object.keys((p.calculations as Record<string, unknown>) || {}).length ||
              Object.keys((p.attributes as Record<string, unknown>) || {}).length ||
              (p.resources as unknown[] | undefined)?.length
          )
      );
      if (!bundle && (activeTable === 'dnd5e' || activeTable === 'tormenta20')) {
        migratedDoc.character.systemId = activeTable;
        if (!hasPersonalOverrides) {
          migratedDoc.character.systemOverrides = legacySystemOverrides(migratedDoc.character);
        }
      }
      const previousSystemId = migratedDoc.character.systemId;
      const systems = remoteSystemsRef.current;
      let profile = systems.find(item => item.id === previousSystemId);
      if (bundle) {
        const matching = systems.find(
          item => item.id === bundle.id && JSON.stringify(item.config) === JSON.stringify(bundle.config)
        );
        if (matching) profile = matching;
        else {
          const title = systems.some(item => item.title === bundle.title)
            ? `${bundle.title} (importado)`
            : bundle.title;
          profile = await api.createSystem({ title, config: bundle.config });
        }
      }
      if (!profile) {
        const legacy = systemDefaultsFromCharacter(migratedDoc.character, migratedDoc.sheetAppearance);
        const title = legacy.title === 'Novo sistema' ? 'Sistema importado' : `${legacy.title} (importado)`;
        profile = await api.createSystem({ title, config: legacy.config });
      }
      if (!profile) throw new Error('Não há sistemas disponíveis para importar esta ficha.');
      if (previousSystemId !== profile.id) {
        const overrides = (migratedDoc.character.systemOverrides || {}) as Record<string, Record<string, unknown>>;
        overrides.profiles ||= {};
        if (overrides.profiles[previousSystemId] && !overrides.profiles[profile.id]) {
          overrides.profiles[profile.id] = structuredClone(overrides.profiles[previousSystemId]);
        }
        const bySystem = overrides.skillsBySystem;
        if (bySystem?.[previousSystemId] && !bySystem[profile.id]) {
          bySystem[profile.id] = structuredClone(bySystem[previousSystemId]);
        }
        migratedDoc.character.systemOverrides = overrides;
        migratedDoc.character.systemId = profile.id;
      }
      await session.create(migratedDoc, await importKey(JSON.stringify(raw)));
      const entry = session.getEntry();
      setCurrentRemoteEntry(entry);
      setReadOnly(false);
      themeManager.setCurrentSheet(entry?.id || session.store.getState().id);
      await refreshRemote();
      setScreen('workspace');
      selectPage('guild-card', { focus: true, push: true });
      return true;
    },
    [mode, refreshRemote, selectPage, store, themeManager]
  );

  const startLocalMigration = useCallback(async () => {
    const candidates = await localCandidates(localStorage, migrateDocument);
    if (!candidates.length) {
      setCloudFeedback('Nenhuma ficha local válida encontrada. Os dados locais foram preservados.');
      return;
    }
    setLocalImportModal(candidates);
  }, []);

  const confirmLocalMigration = useCallback(
    async (selected: LocalSheetCandidate[]) => {
      const session = remoteSessionRef.current;
      if (!session) return;
      for (const item of selected) {
        await session.create(item.document, item.key);
      }
      setCurrentRemoteEntry(session.getEntry());
      setReadOnly(false);
      await refreshRemote();
      setLocalImportModal(null);
      setCloudFeedback('Importação remota confirmada. Os originais continuam neste navegador.');
    },
    [refreshRemote]
  );

  const reloginWithRecovery = useCallback(async () => {
    if (mode === 'local') {
      if (localSessionRef.current && !localSessionRef.current.flush().ok) {
        throw new Error('Exporte sua ficha antes de entrar: o salvamento local falhou.');
      }
      clearEntryMode();
      window.location.assign('/');
      return;
    }
    const session = remoteSessionRef.current;
    const api = remoteApiRef.current;
    const user = accountRef.current.user;
    if (!session || !api || !user) return;
    session.pause();
    api.cancelPending();
    try {
      const loginRecovery = createLoginRecovery();
      loginRecovery.save(user.id, await session.checkpoint());
    } catch {
      throw new Error(
        'Não foi possível guardar a recuperação desta edição. Exporte o JSON antes de entrar novamente.'
      );
    }
    session.dispose();
    clearEntryMode();
    window.location.assign('/auth/google');
  }, [mode]);

  const returnToLogin = useCallback(() => {
    if (localSessionRef.current && !localSessionRef.current.flush().ok) {
      throw new Error('Exporte a ficha antes de voltar: o salvamento local falhou.');
    }
    clearEntryMode();
    window.location.assign('/');
  }, []);

  const logoutAccount = useCallback(async () => {
    const session = remoteSessionRef.current;
    const api = remoteApiRef.current;
    const user = accountRef.current.user;
    if (!session || !api || !user) return;
    if (
      session.hasPending() &&
      !window.confirm(
        'Há alterações sem confirmação remota. Exporte o JSON antes de sair. Confirmar saída e descartar essas alterações?'
      )
    ) {
      return;
    }
    session.pause();
    api.cancelPending();
    try {
      await api.logout();
    } catch (error) {
      if ((error as { status?: number })?.status !== 401) throw error;
    }
    createLoginRecovery().clear(user.id);
    clearEntryMode();
    session.dispose();
    channelRef.current?.postMessage({ type: 'logout', owner: user.id });
    channelRef.current?.close();
    window.location.assign('/');
  }, []);

  const recoverLocalSheet = useCallback(
    (candidate: unknown) => {
      const repository = createSheetRepository(() => localStorage);
      const migrated = migrateDocument(candidate);
      if (recovery?.loaded.raw !== null && recovery?.loaded.raw !== undefined) {
        const backup = repository.backup(recovery.loaded.raw);
        if (!backup.ok) throw backup.error;
      }
      const saved = repository.save(migrated);
      if (!saved.ok) throw saved.error;
      window.location.reload();
    },
    [recovery]
  );

  const changeSheetSystem = useCallback(
    async (sheetId: string, systemId: string): Promise<{ message: string }> => {
      const api = remoteApiRef.current;
      if (!api) throw new Error('Conexão remota indisponível.');
      const systems = remoteSystemsRef.current;
      const profile = systems.find(item => item.id === systemId);
      if (!profile) {
        throw new Error('O sistema selecionado não está disponível na sua conta. Atualize a lista e tente novamente.');
      }
      let pending = pendingSystemAssocRef.current.get(sheetId);
      if (pending && pending.systemId !== systemId) {
        throw new Error('Há uma troca de sistema sem confirmação. Repita a última escolha antes de iniciar outra.');
      }
      if (!pending) {
        const current = await api.get(sheetId);
        if (current.document.character.systemId === systemId) {
          return { message: 'Esta ficha já usa esse sistema.' };
        }
        const workingStore = createStore(migrateDocument(current.document, { allowRuntimeErrors: true }));
        workingStore.setSystemProfiles(systems);
        workingStore.selectSystem(systemId);
        pending = {
          systemId,
          input: {
            document: workingStore.getPersistentDocument(),
            revision: current.revision,
            mutation: crypto.randomUUID()
          }
        };
        pendingSystemAssocRef.current.set(sheetId, pending);
      }
      try {
        await api.update(sheetId, pending.input);
        pendingSystemAssocRef.current.delete(sheetId);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status === 400 || status === 404 || status === 409) {
          pendingSystemAssocRef.current.delete(sheetId);
        }
        throw error;
      }
      await refreshRemote();
      return { message: `Sistema da ficha atualizado para ${profile.title}.` };
    },
    [refreshRemote]
  );

  const createSystemProfile = useCallback(
    async (input: { title: string; config: SystemProfile['config'] }) => {
      if (!remoteApiRef.current) return;
      await remoteApiRef.current.createSystem(input);
      await refreshRemote();
    },
    [refreshRemote]
  );

  const saveSystemProfile = useCallback(
    async (profile: SystemProfile) => {
      if (!remoteApiRef.current) return;
      await remoteApiRef.current.updateSystem(profile.id, {
        title: profile.title,
        revision: profile.revision,
        config: profile.config
      });
      await refreshRemote();
    },
    [refreshRemote]
  );

  const duplicateSystemProfile = useCallback(
    async (profile: SystemProfile) => {
      if (!remoteApiRef.current) return;
      await remoteApiRef.current.createSystem({
        title: `${profile.title} (cópia)`,
        config: profile.config
      });
      await refreshRemote();
    },
    [refreshRemote]
  );

  const deleteSystemProfile = useCallback(
    async (profile: SystemProfile) => {
      if (!remoteApiRef.current) return;
      await remoteApiRef.current.deleteSystem(profile.id, { revision: profile.revision });
      await refreshRemote();
    },
    [refreshRemote]
  );

  const promoteSheetToSystem = useCallback(
    async (input: {
      targetSystemId?: string;
      newSystemTitle?: string;
      options?: PromoteToSystemOptions;
    }): Promise<{ title: string; mode: 'updated' | 'created' }> => {
      const api = remoteApiRef.current;
      if (!api) {
        throw new Error('Entre na sua conta para salvar diretamente nos sistemas da conta (ou use Exportar template JSON).');
      }
      const currentDoc = store.getDocument();
      const customTitle = input.newSystemTitle?.trim();
      if (customTitle) {
        const config = buildSystemConfigFromSheet(currentDoc, undefined, input.options);
        const created = await api.createSystem({ title: customTitle.slice(0, 120), config });
        await refreshRemote();
        return { title: created.title, mode: 'created' };
      }
      const targetId = input.targetSystemId || currentDoc.character.systemId;
      const targetSystem = remoteSystemsRef.current.find(s => s.id === targetId);
      if (!targetSystem) {
        throw new Error('Sistema de destino não encontrado na sua conta. Crie um novo sistema ou escolha outro destino.');
      }
      const nextConfig = buildSystemConfigFromSheet(currentDoc, targetSystem.config, input.options);
      const updated = await api.updateSystem(targetSystem.id, {
        title: targetSystem.title,
        revision: targetSystem.revision,
        config: nextConfig
      });
      await refreshRemote();
      return { title: updated.title, mode: 'updated' };
    },
    [refreshRemote, store]
  );

  const exportCurrentSheetAsSystemTemplate = useCallback(
    (title?: string, options?: PromoteToSystemOptions) => {
      const currentDoc = store.getDocument();
      const targetSystem = remoteSystemsRef.current.find(s => s.id === currentDoc.character.systemId);
      const config = buildSystemConfigFromSheet(currentDoc, targetSystem?.config, options);
      const exportTitle =
        title?.trim() ||
        targetSystem?.title ||
        currentDoc.character.systemTitle ||
        currentDoc.character.info.name ||
        'Sistema personalizado';
      exportSystemTemplateJSONFile({ title: exportTitle, config });
    },
    [store]
  );

  const exportSystemProfileFile = useCallback((profile: SystemProfile) => {
    exportSystemTemplateJSONFile(profile);
  }, []);

  const importSystemProfileFile = useCallback(
    async (file: File): Promise<{ title: string }> => {
      const api = remoteApiRef.current;
      if (!api) throw new Error('Entre na sua conta para importar um sistema.');
      const parsed = await readSystemTemplateFile(file);
      const existingTitles = new Set(remoteSystemsRef.current.map(s => s.title.toLowerCase()));
      const finalTitle = existingTitles.has(parsed.title.toLowerCase())
        ? `${parsed.title} (importado)`
        : parsed.title;
      const created = await api.createSystem({ title: finalTitle.slice(0, 120), config: parsed.config });
      await refreshRemote();
      return { title: created.title };
    },
    [refreshRemote]
  );

  const syncPresetsToSystem = useCallback(
    async (presets: CalculationPreset[]): Promise<{ synced: boolean; systemTitle?: string }> => {
      const api = remoteApiRef.current;
      if (!api) return { synced: false };
      const systemId = store.getState().systemId;
      const targetSystem = remoteSystemsRef.current.find(s => s.id === systemId);
      if (!targetSystem) return { synced: false };
      const nextConfig = structuredClone(targetSystem.config);
      nextConfig.calculations.presets = structuredClone(presets);
      const updated = await api.updateSystem(targetSystem.id, {
        title: targetSystem.title,
        revision: targetSystem.revision,
        config: nextConfig
      });
      await refreshRemote();
      return { synced: true, systemTitle: updated.title };
    },
    [refreshRemote, store]
  );

  const dismissRoll = useCallback((rollId: string) => {
    setRollFeed(prev => prev.filter(item => item.rollId !== rollId));
  }, []);

  const clearRollFeed = useCallback(() => {
    setRollFeed([]);
  }, []);

  const closeContextualRoll = useCallback(() => {
    setPendingContextualRoll(null);
  }, []);

  const rollTarget = useCallback(
    (targetId: string, targetLabel: string, selectedModificationIds?: string[]) => {
      try {
        const currentDoc = store.getDocument();
        if (selectedModificationIds === undefined) {
          const plan = resolveTargetRollPlan(
            currentDoc.character,
            targetId,
            targetLabel,
            currentDoc.sheetAppearance
          );
          if (plan.canRoll && plan.contextualModifications.length > 0) {
            setPendingContextualRoll({
              targetId,
              targetLabel,
              contextualMods: plan.contextualModifications
            });
            return;
          }
        }
        setPendingContextualRoll(null);
        const result = executeTargetRoll(currentDoc.character, targetId, targetLabel, undefined, {
          appearance: currentDoc.sheetAppearance,
          selectedModificationIds: selectedModificationIds || []
        });
        const localItem: VirtualTableRoll = {
          rollId: result.id,
          sheetId: currentRemoteEntry?.id,
          rollerName: accountRef.current.user?.name || 'Você',
          isRemote: false,
          characterName: result.characterName,
          targetId: result.targetId,
          targetLabel: result.targetLabel,
          rollKind: result.rollKind,
          formula: result.formula,
          dice: result.dice,
          modifier: result.modifier,
          modifierLabel: result.modifierLabel,
          ...(result.appliedModifications ? { appliedModifications: result.appliedModifications } : {}),
          ...(result.critical ? { critical: result.critical } : {}),
          total: result.total,
          timestamp: result.timestamp
        };
        setRollFeed(prev => [localItem, ...prev.filter(item => item.rollId !== localItem.rollId)].slice(0, 8));
        const api = remoteApiRef.current;
        if (api && currentRemoteEntry?.id && currentRemoteEntry.accessMode !== 'link') {
          void api.broadcastSheetRoll(currentRemoteEntry.id, result).catch(() => {});
        }
      } catch (error) {
        setCloudFeedback(error instanceof Error ? error.message : 'Não foi possível rolar os dados.');
      }
    },
    [currentRemoteEntry, store]
  );

  const value: AppContextValue = {
    screen,
    mode,
    account,
    loginMessage,
    loginError,
    remoteLocked,
    readOnly,
    saveStatus,
    colorScheme,
    themeStatus,
    activePage,
    navCollapsed,
    removingComponents,
    recordViews,
    recordViewStatus,
    activeRecordTab,
    pageTitleOverride,
    pageDescriptionOverride,
    cloudFeedback,
    pickerFeedback,
    remoteSheets,
    sharedSheets,
    remoteSystems,
    remoteCampaigns,
    currentRemoteEntry,
    isSheetOwner: Boolean(
      mode === 'remote' &&
        account.user?.id &&
        currentRemoteEntry?.ownerId &&
        currentRemoteEntry.ownerId === account.user.id
    ),
    shareAccessNote,
    rollFeed,
    recovery,

    store,
    document: doc,
    calculated,
    calculableIds,
    themeManager,
    activeTheme,
    preferences,
    remoteApi: remoteApiRef.current,

    entryModal,
    componentEditor,
    nameEditorOpen,
    skillTemplateOpen,
    sheetShareOpen,
    portraitEditorOpen,
    rulesDialog,
    themeEditorOpen,
    themeGalleryOpen,
    localImportModal,
    pendingContextualRoll,

    chooseGoogleLogin,
    chooseLocalMode,
    selectPage,
    setActiveRecordTab,
    setRecordView,
    setPageHeadingOverride: (t, d) => {
      setPageTitleOverride(t);
      setPageDescriptionOverride(d);
    },
    toggleNavCollapsed,
    toggleRemovingComponents: () => setRemovingComponents(prev => !prev),
    toggleLightDark,

    openEntryModal: config => setEntryModal(config),
    closeEntryModal: () => setEntryModal(null),
    openComponentEditor: (componentId, createCharacteristic) => {
      if (removingComponents) return;
      setComponentEditor({ componentId, createCharacteristic });
    },
    createCharacteristic: () => {
      const id = uid('stat');
      setComponentEditor({ componentId: `characteristic:${id}`, createCharacteristic: { id } });
    },
    closeComponentEditor: () => setComponentEditor(null),
    setNameEditorOpen,
    setSkillTemplateOpen,
    setSheetShareOpen,
    setPortraitEditorOpen,
    rollTarget,
    closeContextualRoll,
    dismissRoll,
    clearRollFeed,
    openSpellDialog: entry => setRulesDialog({ kind: 'spell', entry }),
    openEffectDialog: effect => setRulesDialog({ kind: 'effect', effect }),
    closeRulesDialog: () => setRulesDialog(null),
    openThemeEditor: tab => setThemeEditorOpen({ open: true, initialTab: tab }),
    closeThemeEditor: () => setThemeEditorOpen({ open: false }),
    openThemeGallery: shareToken => setThemeGalleryOpen({ open: true, shareToken: shareToken ?? null }),
    closeThemeGallery: () => setThemeGalleryOpen({ open: false, shareToken: null }),
    closeLocalImportModal: () => setLocalImportModal(null),

    setCloudFeedback,
    setPickerFeedback,
    showPicker,
    refreshRemote,
    openRemoteSheet,
    createNewSheet,
    saveRemoteSheet,
    saveRemoteCopy,
    deleteRemoteSheet,
    exportCurrentSheet,
    importSheetFile,
    startLocalMigration,
    confirmLocalMigration,
    reloginWithRecovery,
    returnToLogin,
    logoutAccount,
    recoverLocalSheet,

    changeSheetSystem,
    createSystemProfile,
    saveSystemProfile,
    duplicateSystemProfile,
    deleteSystemProfile,
    promoteSheetToSystem,
    exportCurrentSheetAsSystemTemplate,
    exportSystemProfileFile,
    importSystemProfileFile,
    syncPresetsToSystem
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};
