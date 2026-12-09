import { AnimatePresence, motion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Core } from './components/Core';
import { Handoff, TopBar, Telemetry } from './components/Chrome';
import { Visual } from './components/Visuals';
import { AgendaPanel } from './components/dashboard/AgendaPanel';
import { buildAgenda } from './components/dashboard/agenda';
import { CompactStrip } from './components/dashboard/CompactStrip';
import { HeadlineTicker } from './components/dashboard/HeadlineTicker';
import { MarketsPanel } from './components/dashboard/MarketsPanel';
import { NewsStatsPanel } from './components/dashboard/NewsStatsPanel';
import { SystemPanel } from './components/dashboard/SystemPanel';
import { WeatherPanel } from './components/dashboard/WeatherPanel';
import { SleepLayer, WakeChecks, WakeSettings, calibBus } from './components/Wake';
import { ProfileSettings } from './components/Profile';
import { DefterSettings } from './components/Defter';
import { MessageFilter } from './components/MessageFilter';
import { MessageChat } from './components/MessageChat';

/** Türkçe harf ve büyük/küçük farkı gözetmeden karşılaştırma için */
const foldTr = (s: string) => s.toLocaleLowerCase('tr').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
/** Yeni mesaj sesi: kısa, yumuşak iki nota (ses dosyası gerekmez) */
function chime() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.16;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.32);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1000);
  } catch { /* ses çalınamadı */ }
}
import { LibrarySettings } from './components/LibrarySettings';
import { ErrorLog, ExtensionSettings, KeySettings, TakipSettings } from './components/Extensions';
import { MessagingSettings } from './components/Messaging';
import { AndroidSettings } from './components/Android';
import { PortfolioSettings } from './components/Portfolio';
import { ApprovalCards } from './components/Approvals';
import { addNote, patchBook, type Kitap } from './lib/library';
import { VideoPanel, type VideoInfo } from './components/VideoPanel';
import { CameraPanel } from './camera/CameraPanel';
import { HomePanel, HomeToast, getHome, homeAct, type HomeState } from './components/HomePanel';
import type { Kontrol } from './hands/controller';
import type { GezegenTur } from './hands/fx';
import { emitCamera, getCameras, getRole, isCameraEvent, onCamera, setRole, toggleCameraPanel } from './lib/camera';
import { type ElevenUsage, clearConversation, cloneVoice, uploadFile, detectDevice, getDashboard, getHealth, getState, getVoices, metric, postAttention, postSleep, postWake, previewUrl, saveDevice, saveSettings, sendChat, setPhotoMode, stt, subscribe, token, clientId } from './lib/api';
import { startClapListener, type ClapListener } from './lib/clap';
import { shrinkImage } from './lib/image';
import { clearMicSwitch, findWorkingMic, lastMicSwitch, micBoostOn, micConstraints, micInfo, recorderSupported, setMicBoost, startRecording, suspiciousMic, warmMic } from './lib/recorder';
import { MicTest, SpeakerSettings } from './components/MicTest';
import { OfflineVoice } from './components/OfflineVoice';
import { XttsSettings } from './components/XttsSettings';
import { ContactsSettings } from './components/Contacts';
import { MesaiSettings } from './components/MesaiSettings';
import { LiveSheet } from './components/dashboard/LiveParts';
import { DashResizers, usePinch } from './components/dashboard/Resizers';
import { addMesaiEntry, addPortfolio, defterIslem, getDefter, getMesai, getPortfolio, getRecentMessages, type MesaiData, type PortfolioData, type RecentMsg } from './lib/api';
import { ScreenLayout } from './components/ScreenLayout';
import { ExchangeSettings } from './components/Exchanges';
import { ProviderSettings } from './components/Providers';
import { DailySettings, ExpenseSettings } from './components/Daily';
import { TgChannelSettings } from './components/TgChannels';
import { IndicatorSettings } from './components/Indicators';
import { Markdown } from './lib/markdown';
import { createRecognizer, speechRecognitionSupported, voice } from './lib/speech';
import { Conversation, classify, isEcho, type ConvState } from './lib/conversation';
import { KesmeDedektoru, HASSASIYET_ETIKET, type Hassasiyet } from './lib/kesme';
import { ConvDiagnostics } from './components/ConvDiagnostics';
import { LiveVoice, type LiveEvent } from './lib/livevoice';
import { DEVICE_LABEL, type PersonaOption, type ThemeOption, type CoreState, type Ekran, type CurrencyCode, type Dashboard, type Device, type GreetingPeriod, type Health, type JarvisReply, type Sahne, type ServerEvent, type StoredMessage, type UiMode, type VoiceOption, type VoiceSel, type WakeConfig } from './lib/types';
import { atServerTime, clockInfo, keepAwake, listenForCommand, preciseTimeout, startClockSync, syncClock, type CommandListen } from './lib/wake';

type Highlight = CurrencyCode | 'weather';
const NO_HIGHLIGHT: Highlight[] = [];

/** Anlatılan cümlede geçen konular (bir cümle hem havayı hem doları anabilir). "Türk Hava Yolları" havaya sayılmaz. */
function highlightsFor(text: string): Highlight[] {
  const t = text.toLocaleLowerCase('tr');
  const out: Highlight[] = [];
  if (/dolar/.test(t)) out.push('USD');
  if (/\beuro|avro/.test(t)) out.push('EUR');
  if (/sterlin/.test(t)) out.push('GBP');
  if (/(^|[^a-zçğıöşü])hava(?!\s*yol)|yağmur|sıcaklı/.test(t)) out.push('weather');
  return out;
}

const SUGGESTIONS = ['Jarvis, aydınlat beni', 'Devam et'];

/** Akışla gelen cevap: sahneler geldikçe dolar, oynatıcı bir sonraki sahneyi bekler. */
interface Live { id: string; scenes: Sahne[]; voice?: VoiceSel; ended: boolean; wake: (() => void) | null; base: JarvisReply }
const wakeLive = (l: Live) => { const w = l.wake; l.wake = null; w?.(); };
const waitScene = (l: Live, i: number) => new Promise<void>(res => { if (l.scenes[i] || l.ended) res(); else l.wake = res; });
/** Rozet: router → gerçekten çalışan alt model */
const brainLabel = (r: JarvisReply) => (r.router && r.model && r.router !== r.model ? `${r.router} → ${r.model}` : r.model);
const voiceGroup = (v: VoiceOption) => v.label.split(' · ').slice(1).join(' · ') || v.model;
const voiceTone = (f0: number | null) => (f0 === null ? '' : f0 < 110 ? 'derin' : f0 < 160 ? 'orta' : 'ince');

// Mark 2 (yoğun HUD) ayrı parça olarak yüklenir: Mark 1 kullanan cihaz onu indirmez.
const Mark2 = lazy(() => import('./mark2/Mark2'));
// El Kontrolü (kamera + el takibi) ayrı parça: yalnızca açılınca indirilir.
const HandControl = lazy(() => import('./hands/HandControl'));
/** ?el=1 açılışta el kontrolünü açar, ?el=demo kamerasız sentetik ellerle gösterir */
const EL_PARAM = ((q: string | null) => (q === 'demo' ? 'demo' : q === '1' || q === 'kamera' ? 'kamera' : null))(new URLSearchParams(location.search).get('el'));
/** "Jarvis, el kontrolünü aç / kapat" — sunucuya gitmeden arayüzde karşılanır */
const EL_OPEN = /\b(el kontrol[a-zçğıöşü]*|büyü modu[a-zçğıöşü]*)\b.*\b(aç|başlat|etkinleştir)|^(el kontrolü|büyü modu)$/i;
const EL_CLOSE = /\b(el kontrol[a-zçğıöşü]*|büyü modu[a-zçğıöşü]*)\b.*\b(kapat|durdur)/i;
/** ?el=demo&kitaplik=1: kitaplık demosu (prosedürel raf) */
const KITAPLIK_DEMO = new URLSearchParams(location.search).get('kitaplik') === '1';
/** "Jarvis, kitaplığımı tara" / "kitaplığı tarar mısın" / "rafları tara" (El Kontrolü kamerasıyla) */
const KITAPLIK_TARA = /(kitapl[ıi]k|kitapl[ıi][gğ][ıi](m[ıi])?|raflar[ıi](m[ıi])?)\s.*?\btar(a|ar|at)/i;
/** Kitap açıkken: "Jarvis, bunu özetle", "kitabı özetle", "özetini oku" */
/** Kitap açıkken: "Jarvis, not al: …", "buna not ekle …", "alıntı ekle: …" → o kitaba eklenir (modele gitmez) */
const KITABA_NOT = /^\s*(jarvis[,\s]+)?(bunu\s+|buna\s+|bu kitaba\s+|kitaba\s+)?(not al|not ekle|notlara ekle|alıntı ekle|alıntı al|alıntılara ekle)\s*[:,.\-–]?\s*(.+)$/i;
/** Kitap açıkken: "Jarvis, bu kitabın adı Davranış" → açık kitap adlandırılır, Jarvis sayfaları dolar */
const KITABIN_ADI = /(^|\s)(bu\s+)?kitab[ıi]n\s+ad[ıi](?:\s*[:,]\s*|\s+)["“']?(?!(?:ne|nedir|neydi)\s*\??\s*$)([^?]+?)["”']?[.!]?\s*$/i;
/** El Kontrolü açıkken: "Jarvis, Mars yap", "Jüpiter'e çevir", "gezegeni Dünya yap", "Güneş olsun" */
const GEZEGEN_KOMUT = /(?:^|\s)(dünya|mars|jüpiter|jupiter|satürn|saturn|ay|güneş)(?:['’]?(?:y?[aeıiuü]|[dt][ae]|n[ıiuü]n))?\s+(yap|çevir|olsun|getir|dönüştür|oluştur)/i;
const GEZEGEN_ADI: Record<string, GezegenTur> = { dünya: 'dunya', mars: 'mars', jüpiter: 'jupiter', jupiter: 'jupiter', satürn: 'saturn', saturn: 'saturn', ay: 'ay', güneş: 'gunes' };
const BUNU_OZETLE = /(^|\s)(bunu|kitab[ıi]|bu kitab[ıi])\s+(özetle|özetler misin|anlat|oku)(?=$|[\s,.!?])|(^|\s)özetini\s+(oku|söyle)/i;
/** ?ui=mark2 ya da ?ui=mark1: ortak ayarı değiştirmeden yalnızca bu sekmede dene */
const UI_OVERRIDE = ((q: string | null) => (q === 'mark1' || q === 'mark2' ? q : null))(new URLSearchParams(location.search).get('ui'));

/** Çekirdeğe sabit bir fonksiyon: her render'da yeni `bind` çekirdeğin çizim döngüsünü baştan kuruyordu. */
const coreLevel = () => voice.level();

type WakeState = 'awake' | 'sleep' | 'attention' | 'waking';
/** Açılış sekansı: 0 parlama · 0,3 halkalar · 1,2 kontroller · 2,2 paneller · 2,6 karşılama */
type Phase = 'spark' | 'rings' | 'checks' | 'panels' | 'done';
type WakeEvent = Extract<ServerEvent, { type: 'wake' }>;
const SEQ = { rings: 300, checks: 1200, panels: 2200, greet: 2600 };

/** Sunucuyla aynı kural (İstanbul saati): karşılamayı önceden yüklemek için */
function periodNow(): GreetingPeriod {
  const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Istanbul' }));
  return h >= 5 && h < 12 ? 'sabah' : h >= 12 && h < 18 ? 'gun' : 'aksam';
}
const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;

const photoSrc = (url: string) => (url.startsWith('/api/') && token ? `${url}&token=${encodeURIComponent(token)}` : url);

export default function App() {
  const [device, setDevice] = useState<Device>(detectDevice);
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [online, setOnline] = useState<Device[]>([]);
  const [connected, setConnected] = useState(false);
  const [mock, setMock] = useState(false);
  const [photoMode, setMode] = useState<'haber' | 'video'>('haber');
  const [core, setCore] = useState<CoreState>('idle');
  const [telemetry, setTelemetry] = useState<string[]>([]);
  const [reply, setReply] = useState<JarvisReply | null>(null);
  const [sceneIdx, setSceneIdx] = useState(-1);
  const [model, setModel] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [interim, setInterim] = useState('');
  const [drawer, setDrawer] = useState<null | 'detay' | 'gecmis' | 'ayarlar'>(null);
  const [handoff, setHandoff] = useState<{ kind: 'out' | 'in'; from: Device | null; to: Device } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const playToken = useRef(0);
  /** Oynatılan sahne (söze girilince kaldığı yer) */
  const sceneIdxRef = useRef(-1);
  const recRef = useRef<{ stop(): void } | null>(null);
  // Canlı ses (Gemini Live): mikrofona basınca hızlı, söz kesilebilen sohbet. Açılamazsa normal mikrofona düşer.
  const [micBoost, setMicBoostState] = useState(() => micBoostOn());
  const [canliMod, setCanliMod] = useState(() => { try { return localStorage.getItem('jarvis.canli') !== '0'; } catch { return true; } });
  const liveVoiceRef = useRef<LiveVoice | null>(null);
  const liveFailedRef = useRef(false);
  const liveHeardRef = useRef('');
  const liveRef = useRef<Live | null>(null);
  /** Gönderme anı: "ilk sahne geldi" ve "ilk ses çalmaya başladı" ölçümü için */
  const t0Ref = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Seslendiren (tüm cihazlarda ortak; sunucuda saklanır)
  const [voiceSel, setVoiceSel] = useState<VoiceSel | null>(null);
  // Konuşma tonu ve renk teması (tüm cihazlarda ortak; sunucuda saklanır)
  const [persona, setPersona] = useState('profesyonel');
  const [hiz, setHiz] = useState<'hizli' | 'dengeli'>('dengeli');
  const [hizliModel, setHizliModel] = useState<string | null>(null);
  const [personas, setPersonas] = useState<PersonaOption[]>([]);
  const [theme, setTheme] = useState('jarvis');
  const [themes, setThemes] = useState<ThemeOption[]>([]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  // Ana ekran düzeni: genel büyüklük (zoom), çekirdek, yazı, yan paneller
  const [ekran, setEkran] = useState<Ekran>({ genel: 1, cekirdek: 1, yazi: 1, panel: 1, paneller: 'hepsi', kartlar: { hava: 1, sistem: 1, piyasa: 1, gundem: 1 } });
  useEffect(() => {
    const r = document.documentElement;
    r.style.setProperty('--ui-zoom', String(ekran.genel));
    r.style.setProperty('--core-scale', String(ekran.cekirdek));
    r.style.setProperty('--caption-scale', String(ekran.yazi));
    r.style.setProperty('--side-scale', String(ekran.panel));
    r.dataset.paneller = ekran.paneller;
    // Kart yükseklikleri: hepsi normalse sayfanın kendi düzeni; biri değiştiyse sütundaki kartlar alanı oranla paylaşır
    const k = ekran.kartlar ?? { hava: 1, sistem: 1, piyasa: 1, gundem: 1 };
    for (const [ad, v] of Object.entries(k)) r.style.setProperty(`--k-${ad}`, String(v));
    r.dataset.kartlar = Object.values(k).every(v => v === 1) ? '' : 'ozel';
    r.dataset.gizliKartlar = Object.entries(k).filter(([, v]) => v === 0).map(([ad]) => ad).join(' ');
  }, [ekran]);
  // Onay kartları: SSE "onay" olayıyla yenilenir
  const [approvalKey, setApprovalKey] = useState(0);
  // Dokunulacak link kartları (ör. Google Play'de aç); en fazla 3, ✕ ile kapanır
  const [links, setLinks] = useState<{ id: number; baslik: string; aciklama?: string; url: string; dugme?: string }[]>([]);
  const [sfxOn, setSfxOn] = useState(true);
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [elevenUse, setElevenUse] = useState<ElevenUsage | null>(null);
  const [bVoices, setBVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speedDraft, setSpeedDraft] = useState<number | null>(null);
  const previewRef = useRef<HTMLAudioElement | null>(null);
  // Brifing komutunda açılış, cevap yazılmadan önce çalınır; brifing gelince o sahne atlanır.
  const openingRef = useRef<{ text: string; done: Promise<void> } | null>(null);
  const [preCaption, setPreCaption] = useState('');
  const preCaptionRef = useRef('');
  preCaptionRef.current = preCaption;
  // Sabah panosu: ilk yüklemede çekilir, sonra sunucu 5 dakikada bir SSE ile yeniler.
  const [dash, setDash] = useState<Dashboard | null>(null);
  // Ana ekran kartları: portföy (Piyasalar kartında) ve son mesajlar (Gündem kartında); telefonda şeritteki düğmelerle
  const [portfoy, setPortfoy] = useState<PortfolioData | null>(null);
  const [mesajlar, setMesajlar] = useState<RecentMsg[] | null>(null);
  const [okunmamis, setOkunmamis] = useState(0);
  const [sheet, setSheet] = useState<'' | 'portfoy' | 'mesaj' | 'mesai'>('');
  const [mesai, setMesai] = useState<MesaiData | null>(null);
  const loadMesai = useCallback(() => { getMesai().then(setMesai).catch(() => {}); }, []);
  const addMesai = (saat: number, tarih?: string) => addMesaiEntry(saat, tarih).then(m => { setMesai(m); flash(`Mesai eklendi: ${saat} saat`); }).catch(e => flash(e.message));
  useEffect(() => { loadMesai(); }, [loadMesai]);
  // Gündem kartında görünecek mesajlar (Ayarlar → Ekran düzeni ya da Jarvis: "sadece WhatsApp mesajları görünsün")
  const shownMsgs = useMemo(() => {
    if (!mesajlar) return null;
    const f = ekran.mesajlar;
    if (!f) return mesajlar;
    return mesajlar.filter(m => (m.arama ? f.arama : m.platform === 'whatsapp' ? f.whatsapp : m.platform === 'telegram' ? f.telegram : true) && (f.grup || !m.grup) && (!f.sadeceOkunmamis || !m.okundu));
  }, [mesajlar, ekran.mesajlar]);
  // Fareyle / dokunarak boyutlandırma: sürüklerken anında, bırakınca kaydedilir (diğer cihazlara da geçer)
  const ekranLocal = useCallback((p: Partial<Ekran>) => setEkran(x => ({ ...x, ...p })), []);
  const ekranCommit = useCallback((p: Partial<Ekran>) => { setEkran(x => ({ ...x, ...p })); saveSettings({ ekran: p }).catch(() => {}); }, []);
  const pinch = usePinch(ekran, ekranLocal, ekranCommit);
  const addHolding = (sembol: string, adet: number, maliyet: number) => addPortfolio(sembol, adet, maliyet)
    .then(() => getPortfolio()).then(p => { setPortfoy(p); flash(`${sembol.toUpperCase()} portföye eklendi`); }).catch(e => flash(e.message));
  // Kişi filtresi sunucuda uygulanır: son 15 mesaj seçilen kişilerin son 15 mesajı olsun (aksi hâlde başkalarının mesajları sığdırmazdı)
  const kisiKey = (ekran.mesajlar?.kisiler ?? []).join(',');
  const [msgFilterOpen, setMsgFilterOpen] = useState(false);
  // Açık sohbet penceresi (mesaja ya da yeni mesaj bildirimine tıklayınca) ve ekranda duran yeni mesaj bildirimi
  const [chatId, setChatId] = useState<string | null>(null);
  const [bildirim, setBildirim] = useState<{ id?: string; ad: string; metin: string; platform: string; grup: boolean } | null>(null);
  const bildirimT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openMsg = useCallback((m: { id: string }) => { setChatId(m.id); setBildirim(null); }, []);
  // Olay dinleyicisi bir kez kurulur: güncel filtreyi ve yükleyiciyi ref'ten okur
  const msgKisiRef = useRef<string[]>([]);
  msgKisiRef.current = ekran.mesajlar?.kisiler ?? [];
  const loadMsgs = useCallback(() => { getRecentMessages(15, kisiKey ? kisiKey.split(',') : []).then(r => { setMesajlar(r.mesajlar); setOkunmamis(r.okunmamis); }).catch(() => {}); }, [kisiKey]);
  const loadMsgsRef = useRef(loadMsgs);
  loadMsgsRef.current = loadMsgs;
  useEffect(() => {
    const pf = () => getPortfolio().then(p => setPortfoy(p.hata ? null : p)).catch(() => {});
    pf(); loadMsgs();
    const t1 = setInterval(pf, 5 * 60_000), t2 = setInterval(loadMsgs, 60_000);
    return () => { clearInterval(t1); clearInterval(t2); };
  }, [loadMsgs]);
  const [dashTried, setDashTried] = useState(false);
  const [hl, setHl] = useState<Highlight[]>(NO_HIGHLIGHT);
  // Jarvis içinde açılan YouTube videosu
  const [video, setVideo] = useState<VideoInfo | null>(null);
  const videoRef = useRef(video);
  videoRef.current = video;
  // İki alkışla uyanma
  const [uiShared, setUi] = useState<UiMode>('mark1');
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [userName, setUserName] = useState('');
  // Akıllı ev
  const [home, setHome] = useState<HomeState | null>(null);
  const [homeOpen, setHomeOpen] = useState(false);
  const [homeToast, setHomeToast] = useState<string | null>(null);
  // El kontrolü
  const [hands, setHands] = useState<null | 'kamera' | 'demo'>(EL_PARAM);
  const handsRef = useRef(hands);
  handsRef.current = hands;
  // Kitaplık: SSE ile değişince artar (El Kontrolü ve Ayarlar yeniden yükler); sesli tarama sinyali; açık kitap
  const [libKey, setLibKey] = useState(0);
  const [scanSig, setScanSig] = useState(0);
  const openBook = useRef<Kitap | null>(null);
  const [planetCmd, setPlanetCmd] = useState<{ tur: GezegenTur; n: number } | null>(null);
  const homeRef = useRef(home);
  homeRef.current = home;
  useEffect(() => { getHome().then(h => h && setHome(h)); }, []);
  const [camCount, setCamCount] = useState(0);
  useEffect(() => {
    if (!cameraEnabled) return;
    getCameras().then(r => r && setCamCount(r.cameras.length));
    return onCamera(e => { if (e.type === 'cameras') setCamCount(e.cameras.length); });
  }, [cameraEnabled]);
  /** "Kamera" düğmesi: canlı kamera paneli; bağlı kamera yoksa nasıl bağlanacağını söyler */
  const openLiveCamera = () => {
    if (!cameraEnabled) return flash('Kamera özelliği kapalı: sunucuda ACCESS_TOKEN tanımlı değil.');
    if (!camCount) return flash("Henüz kamera cihazı bağlı değil efendim. Eski iPhone'da Jarvis'i açıp Ayarlar → Bu cihazın rolü → Kamera seçin.");
    toggleCameraPanel();
  };
  const ui: UiMode = UI_OVERRIDE ?? uiShared;
  const [wake, setWake] = useState<WakeConfig | null>(null);
  const [wstate, setWstate] = useState<WakeState>('awake');
  const [phase, setPhase] = useState<Phase>('done');
  const [introAt, setIntroAt] = useState<number | null>(null);
  const [panelKey, setPanelKey] = useState(0);
  const [entering, setEntering] = useState(false);
  const [checks, setChecks] = useState<{ health: Health | null; failed: boolean } | null>(null);
  const [glow, setGlow] = useState(false);
  const [soundHint, setSoundHint] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [heardLive, setHeardLive] = useState('');
  const [calibrating, setCalibrating] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const wstateRef = useRef(wstate);
  wstateRef.current = wstate;
  const wakeRef = useRef(wake);
  wakeRef.current = wake;
  const coreRef = useRef(core);
  coreRef.current = core;
  const calibRef = useRef(calibrating);
  calibRef.current = calibrating;
  /** Sekans zamanlayıcılarının iptal fonksiyonları */
  const seqTimers = useRef<(() => void)[]>([]);
  const healthRef = useRef<{ at: number; p: Promise<Health | null> } | null>(null);
  const pendingGreet = useRef<(() => void) | null>(null);
  const clapRef = useRef<ClapListener | null>(null);
  const commandRef = useRef<CommandListen | null>(null);
  const lastActive = useRef(Date.now());
  const cancelWakeRef = useRef<(() => void) | null>(null);

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 3200); };

  const syncReply = (l: Live) => setReply({ ...l.base, sahneler: l.scenes.slice() });

  // ---- Sahne oynatıcı: sahneler geldikçe çalar; sahne süresini sesin kendisi belirler ----
  const runPlayer = useCallback(async (l: Live, from = 0) => {
    // Açılış komut anında çalındıysa bitmesini bekle, brifinge 2. sahneden devam et.
    const pre = openingRef.current;
    openingRef.current = null;
    let start = from;
    if (pre) {
      const before = playToken.current;
      await waitScene(l, 0);
      if (playToken.current !== before) return;
      if (l.scenes[0]?.ses === pre.text) {
        await pre.done;
        if (playToken.current !== before) return;
        start = 1;
      }
    }
    const my = ++playToken.current;
    voice.stop();
    setPreCaption('');
    // Ses ve hız bu cevaba sabit: cevap sürerken Ayarlar'dan değişse de bu cevap tek sesle biter.
    voice.rate = l.voice?.speed ?? voice.rate;
    voice.beginReply();
    setCore('speaking');
    for (let i = start; ; i++) {
      await waitScene(l, i);
      if (playToken.current !== my) return;
      const sc = l.scenes[i];
      if (!sc) break;
      const n = l.ended ? l.scenes.length : undefined;
      // Sıradaki sahnelerin sesini önden iste (sunucu aynı anda en fazla 3 üretir, sıra korunur).
      // Önceki/sonraki cümle bağlamı: ElevenLabs tonlamayı sahneler arasında sürdürür (diğer seslerde yok sayılır)
      const ctx = (j: number) => ({ prev: l.scenes[j - 1]?.ses, next: l.scenes[j + 1]?.ses });
      l.scenes.slice(i, i + 3).forEach((s, k) => voice.preload(s.ses, l.voice, i + k + 1, n, false, ctx(i + k)));
      setSceneIdx(i);
      sceneIdxRef.current = i;
      voice.blip();
      // Eskiden her sahneye max(2,6 sn, 45 ms × karakter) zorla bekleniyordu. Artık süreyi ses belirler;
      // yalnızca görselli sahnelerde animasyon tamamlansın diye en fazla 1,2 sn alt sınır var.
      const minMs = sc.gorsel.tip !== 'yok' ? 1200 : 0;
      await Promise.all([voice.speak(sc.ses, l.voice, i + 1, n, ctx(i)), new Promise(r => setTimeout(r, minMs))]);
      if (playToken.current !== my) return;
      // Video sahnesi: cümleden sonra video Jarvis'in içinde açılır, cevap burada biter (sesler çakışmasın)
      if (sc.gorsel.tip === 'video') {
        setVideo({ id: sc.gorsel.youtube_id, title: sc.gorsel.baslik, channel: sc.gorsel.kanal, external: !!sc.gorsel.harici, vertical: !!sc.gorsel.dikey });
        break;
      }
      await new Promise(r => setTimeout(r, 80));
    }
    if (playToken.current === my) {
      setCore('idle');
      setSceneIdx(l.scenes.length); // bitti
    }
  }, []);

  /** Tamamlanmış bir cevabı (geçmişten) baştan oynatır. */
  const play = useCallback((r: JarvisReply) => {
    const l: Live = { id: r.id, scenes: r.sahneler.slice(), voice: r.voice, ended: true, wake: null, base: r };
    liveRef.current = l;
    setReply(r);
    setModel(brainLabel(r));
    return runPlayer(l);
  }, [runPlayer]);

  // ---- Anında açılış: brifing komutu gelir gelmez önbellekteki açılış cümlesi ----
  const playOpening = useCallback((text: string, v: VoiceSel) => {
    const my = playToken.current;
    setPreCaption(text);
    setCore('speaking');
    voice.blip();
    voice.rate = v.speed;
    voice.beginReply();
    const done = voice.speak(text, v).then(() => {
      if (playToken.current !== my) return;
      setPreCaption('');
      setCore('thinking'); // brifing yazılırken HUD taramaya devam eder
    });
    openingRef.current = { text, done };
  }, []);

  const stopPlayback = () => { playToken.current++; voice.stop(); setPreCaption(''); setCore('idle'); };
  const closeVideo = useCallback(() => setVideo(null), []);

  // =================================================================== İki alkışla uyanma
  const clearSeq = () => { seqTimers.current.forEach(c => c()); seqTimers.current = []; };
  /** Sistem kontrolleri: dikkat anında istenir, uyanışta (15 sn içindeyse) aynı sonuç kullanılır. */
  const fetchHealth = () => {
    const h = healthRef.current;
    if (h && Date.now() - h.at < 15_000) return h.p;
    const p = getHealth();
    healthRef.current = { at: Date.now(), p };
    return p;
  };

  const enterSleep = () => {
    stopPlayback();
    recRef.current?.stop();
    commandRef.current?.cancel();
    cancelWakeRef.current?.();
    clearSeq();
    pendingGreet.current = null;
    setVideo(null);
    setDrawer(null);
    setCalibrating(false);
    setChecks(null);
    setSoundHint(false);
    setEntering(false);
    setPhase('done');
    setIntroAt(null);
    setWstate('sleep');
  };

  /** Karşılama: sesi yalnızca karşılayan cihaz çalar; diğerleri altyazı + çekirdek animasyonu. */
  const greet = (e: WakeEvent, isGreeter: boolean) => {
    const text = e.greeting.text;
    const my = ++playToken.current;
    setSceneIdx(-1); sceneIdxRef.current = -1;
    setPreCaption(text);
    setCore('speaking');
    const end = () => {
      if (playToken.current !== my) return;
      setPreCaption('');
      setCore('idle');
    };
    if (!isGreeter) {
      const ms = Math.max(1400, (text.length * 70) / (e.voice.speed || 1));
      voice.mimic(ms);
      seqTimers.current.push(preciseTimeout(end, ms));
      return;
    }
    const t0 = performance.now();
    const prev = voice.onPlay;
    voice.onPlay = () => { voice.onPlay = prev; metric('karşılama çalmaya başladı', performance.now() - t0, 'sekansın 2,6. saniyesinden itibaren'); };
    voice.rate = e.voice.speed;
    voice.beginReply();
    voice.speak(text, e.voice).then(() => {
      voice.onPlay = prev;
      end();
      if (e.brief && playToken.current === my) submit('Jarvis, aydınlat beni');
    });
  };

  /** Sunucunun verdiği anda (at) açılış sekansı; tüm cihazlar aynı anda. */
  const runWake = (e: WakeEvent) => {
    const isGreeter = e.greeter === device;
    const asleep = wstateRef.current !== 'awake';
    if (wstateRef.current === 'waking') return; // aynı uyanış ikinci kez gelmez ama emniyet
    if (isGreeter) voice.preload(e.greeting.text, e.voice, undefined, undefined, true);
    const hp = fetchHealth();
    clearSeq();
    lastActive.current = Date.now();
    // Ses kilidi: karşılayan cihazda bağlam askıdaysa sürdürmeyi dene (iOS ekran kilidi sonrası)
    const audioOk = isGreeter ? voice.resume() : Promise.resolve(true);
    let skipGreet = false;
    const cancel = atServerTime(e.at, late => {
      const c = clockInfo();
      console.info(`[uyanış] sekans başladı · sapma ${late} ms · saat ofseti ${c.offset} ms (rtt ${c.rtt} ms)`);
      metric('uyanış başladı', late, `${DEVICE_LABEL[device]} · sapma (+geç/−erken) · ofset ${c.offset} ms · rtt ${c.rtt} ms · ${e.via}`);
      const t0 = performance.now() - Math.max(0, late); // geç başladıysak sekans zamanında yetişsin
      const at = (ms: number, fn: () => void) => seqTimers.current.push(preciseTimeout(fn, Math.max(0, ms - (performance.now() - t0))));
      audioOk.then(ok => {
        if (!isGreeter) return;
        if (ok) voice.chime();
        else setSoundHint(true);
      });
      if (!asleep && !isGreeter && coreRef.current !== 'idle') skipGreet = true; // bu cihaz meşgul: araya girme
      if (asleep) {
        stopPlayback();
        setIntroAt(t0);
        setPhase('spark');
        setWstate('waking');
        setChecks(null);
        at(SEQ.rings, () => setPhase('rings'));
        at(SEQ.checks, () => {
          setPhase('checks');
          setChecks({ health: null, failed: false });
          hp.then(h => setChecks(c => (c ? { health: h, failed: !h } : c)));
        });
        at(SEQ.panels, () => { setPhase('panels'); setPanelKey(k => k + 1); setEntering(true); });
        at(SEQ.panels + 1200, () => setEntering(false));
        at(SEQ.greet + 3200, () => setChecks(null));
      } else {
        // Uyumayan cihaz: kısa bir parlama
        setGlow(true);
        at(900, () => setGlow(false));
      }
      at(SEQ.greet, () => {
        setPhase('done');
        setWstate('awake');
        if (skipGreet) return;
        audioOk.then(ok => {
          if (!isGreeter || ok || voice.unlocked) return greet(e, isGreeter);
          // iOS ses kilidi: sekans sessiz oynadı; altyazı şimdi, ses ilk dokunuşta
          setPreCaption(e.greeting.text);
          pendingGreet.current = () => { setSoundHint(false); greet(e, true); };
        });
      });
    });
    cancelWakeRef.current = cancel;
  };

  /** Dinleyici cihaz: çift alkış duyuldu. */
  const onDoubleClap = async () => {
    const cfg = wakeRef.current;
    if (!cfg || wstateRef.current !== 'sleep' || commandRef.current) return;
    if (cfg.mode === 'clap') { postWake('çift alkış'); return; }
    postAttention(device);
    const cmd = listenForCommand({ ms: 4000, strict: false, ctx: voice.context ?? undefined, stream: clapRef.current?.stream, onInterim: setHeardLive });
    commandRef.current = cmd;
    const r = await cmd.result;
    commandRef.current = null;
    setHeardLive('');
    console.info(`[uyanış] komut ${r.matched ? 'eşleşti' : 'gelmedi'} · ${r.via ?? '—'} · ${r.ms} ms · "${r.heard}"`);
    metric('uyanış komutu', r.ms, `${r.matched ? 'eşleşti' : 'gelmedi'} · yakalayan: ${r.via ?? '—'} · "${r.heard.slice(0, 40)}"`);
    if (r.matched) postWake(`çift alkış + ses (${r.via === 'webspeech' ? 'Web Speech' : 'RouteLLM'})`, r.heard);
    else postAttention(device, true, r.heard);
  };

  // ---- Sunucu olayları ----
  useEffect(() => {
    getState()
      .then(s => {
        setMessages(s.messages);
        setOnline(s.online);
        setMock(s.mock);
        setMode(s.photoMode);
        voice.serverTts = s.tts;
        voice.sfx = s.sfx;
        voice.rate = s.voice.speed;
        setVoiceSel(s.voice);
        setSfxOn(s.sfx);
        setWake(s.wake);
        setUi(s.ui ?? 'mark1');
        if (s.persona) setPersona(s.persona);
        if (s.hiz) setHiz(s.hiz);
        setHizliModel(s.hizliModel ?? null);
        setPersonas(s.personas ?? []);
        if (s.theme) setTheme(s.theme);
        if (s.ekran) setEkran(s.ekran);
        setThemes(s.themes ?? []);
        setCameraEnabled(!!s.camera?.enabled);
        setUserName(s.userName || '');
        const last = [...s.messages].reverse().find(m => m.reply);
        if (last?.reply) { setReply(last.reply); setModel(brainLabel(last.reply)); setSceneIdx(last.reply.sahneler.length); }
      })
      .catch(e => setError(e.message));
  }, []);

  useEffect(() => {
    return subscribe(device, (e: ServerEvent) => {
      if (isCameraEvent(e)) { emitCamera(e); return; } // kamera paneli dinler
      if (e.type === 'kitaplik') { setLibKey(k => k + 1); return; }
      if (e.type === 'home') {
        setHome(e);
        if (e.last) {
          const d = e.devices.find(x => x.id === e.last!.id);
          setHomeToast(`${d?.ad ?? e.last.id} · ${e.last.ozet}`);
          setTimeout(() => setHomeToast(t => (t?.startsWith(d?.ad ?? e.last!.id) ? null : t)), 2800);
        }
        return;
      }
      const mine = 'origin' in e && e.origin === clientId;
      switch (e.type) {
        case 'presence': setOnline(e.online); break;
        case 'user':
          setMessages(m => [...m, e.message]);
          if (!mine) flash(`${DEVICE_LABEL[e.message.device]}: “${e.message.text}”`);
          break;
        case 'progress': if (mine) setTelemetry(t => [...t, e.line]); break;
        case 'opening': if (mine) playOpening(e.text, e.voice); break;
        case 'scene': {
          if (!mine) break;
          let l = liveRef.current;
          if (!l || l.id !== e.replyId) {
            const base: JarvisReply = { id: e.replyId, sahneler: [], detay: '', model: null, tool_log: [], device, created_at: new Date().toISOString(), voice: e.voice };
            l = { id: e.replyId, scenes: [], voice: e.voice, ended: false, wake: null, base };
            liveRef.current = l;
            l.scenes[e.index] = e.sahne;
            syncReply(l);
            if (t0Ref.current !== null) metric('ilk sahne geldi', performance.now() - t0Ref.current);
            runPlayer(l);
          } else {
            l.scenes[e.index] = e.sahne;
            syncReply(l);
            wakeLive(l);
          }
          break;
        }
        case 'scene_update': {
          const l = liveRef.current;
          if (mine && l?.id === e.replyId && l.scenes[e.index]) {
            l.scenes[e.index] = { ...l.scenes[e.index], gorsel: { ...l.scenes[e.index].gorsel, foto: e.foto } };
            syncReply(l);
          }
          break;
        }
        case 'scene_end': {
          const l = liveRef.current;
          if (mine && l?.id === e.replyId) { l.ended = true; wakeLive(l); }
          break;
        }
        case 'reply': {
          setMessages(m => [...m, e.message]);
          const r = e.message.reply;
          if (!r) break;
          setModel(brainLabel(r)); // cevap başına rozet
          console.info(`[beyin] ${r.router ?? '?'} → ${r.model ?? '?'}`);
          if (!mine) break;
          const l = liveRef.current;
          if (l && l.id === r.id) {
            // Akış zaten çalıyor: son hali (detay, geç gelen görseller) yerine koy.
            l.scenes = r.sahneler.slice();
            l.base = r;
            l.ended = true;
            syncReply(l);
            wakeLive(l);
          } else play(r);
          break;
        }
        case 'error': {
          if (!mine) break;
          openingRef.current = null;
          const l = liveRef.current;
          if (l) { l.ended = true; wakeLive(l); }
          setPreCaption(''); setCore('idle'); setTelemetry(t => [...t, 'hata: ' + e.error]);
          break;
        }
        case 'handoff':
          if (e.toClient === clientId) setHandoff({ kind: 'in', from: e.from, to: e.to });
          else { stopPlayback(); setHandoff({ kind: 'out', from: e.from, to: e.to }); }
          setTimeout(() => setHandoff(null), 2200);
          break;
        case 'attention':
          if (wstateRef.current !== 'sleep') break;
          setWstate('attention');
          fetchHealth();
          // Emniyet: dinleyiciden haber gelmezse uykuya dön
          seqTimers.current.push(preciseTimeout(() => wstateRef.current === 'attention' && setWstate('sleep'), e.ms + 8000));
          break;
        case 'attention_end':
          if (wstateRef.current === 'attention') setWstate('sleep');
          break;
        case 'wake': runWake(e); break;
        case 'sleep': enterSleep(); break;
        case 'settings':
          setWake(e.wake);
          if (e.ui) setUi(e.ui);
          if (e.persona) setPersona(e.persona);
          if (e.theme) setTheme(e.theme);
          if (e.ekran) setEkran(e.ekran);
          if (e.hiz) setHiz(e.hiz);
          setMode(e.photoMode);
          setVoiceSel(e.voice);
          setSfxOn(e.sfx);
          voice.sfx = e.sfx;
          // Yeni ses bir SONRAKİ cevaptan geçerli (oynatıcı her cevabın başında sabitler).
          voice.serverTts = e.voice.model !== 'browser' && !mock;
          break;
        case 'dashboard': setDash(e.data); setDashTried(true); break;
        case 'cleared': setMessages([]); setReply(null); setSceneIdx(-1); sceneIdxRef.current = -1; break;
        // Ayarlar'dan anahtar kaydedildi: sunucu yeni değerlerle açılınca sayfa da baştan yüklensin (demo modu vb.)
        case 'restarting': setTimeout(() => location.reload(), 4000); break;
        case 'onay': setApprovalKey(k => k + 1); if (e.yeni) flash(`Onay bekliyor: ${e.yeni.baslik}`); break;
        case 'gorev': setLinks(l => [...l.slice(-2), { id: Date.now(), baslik: '✅ Arka plan görevi bitti', aciklama: e.baslik, url: '' }]); break;
        case 'link': if (/^(https:\/\/|tel:\+?\d{6,16}$)/.test(e.url)) setLinks(l => [...l.slice(-2), { id: Date.now(), baslik: e.baslik, aciklama: e.aciklama, url: e.url, dugme: e.dugme }]); break;
        case 'robot': flash(`🤖 ${e.metin}`); break;
        case 'alarm': flash(`🔔 ${e.ad}: ${e.fiyat.toLocaleString('tr-TR')} · hedef ${e.kosul === 'ust' ? '≥' : '≤'} ${e.hedef.toLocaleString('tr-TR')}`); break;
        case 'mesai': loadMesai(); break;
        case 'mesaj': {
          loadMsgsRef.current();
          const kim = `${e.kisi} ${e.sohbet ?? ''}`;
          const secili = msgKisiRef.current;
          const ilgili = !secili.length || secili.some(k => foldTr(kim).includes(foldTr(k)));
          const ozet = e.arama ? `${e.platform === 'telefon' ? e.metin : 'aradı'}` : e.metin;
          if (ilgili && !e.otomatik) {
            // Seçili kişilerden gelen mesaj: ekranda 20 sn duran, tıklanınca sohbeti açan bildirim + kısa ses
            setBildirim({ id: e.id, ad: e.grup && e.sohbet ? `${e.sohbet} · ${e.kisi}` : e.kisi, metin: ozet, platform: e.platform, grup: !!e.grup });
            if (bildirimT.current) clearTimeout(bildirimT.current);
            bildirimT.current = setTimeout(() => setBildirim(null), 20_000);
            chime();
            try { if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification(`💬 ${e.kisi}`, { body: ozet.slice(0, 120), tag: 'jarvis-mesaj' }); } catch { /* yok */ }
          } else if (!secili.length) flash(`${{ whatsapp: 'WhatsApp', telegram: 'Telegram', telefon: '📞 Telefon' }[e.platform]} · ${e.kisi}: ${ozet}`);
          break;
        }
        case 'mesaj_okundu': loadMsgsRef.current(); break;
        case 'duyuru': {
          flash(`📣 ${e.metin}`);
          if (device !== 'masaustu') break; // aynı rapor üç cihazda birden okunmasın
          // Jarvis o an konuşuyorsa sözünü kesme: bitmesini bekle (en çok ~1 dk)
          const say = (kalan: number) => {
            if (voice.isPlaying() && kalan > 0) { setTimeout(() => say(kalan - 1), 3000); return; }
            voice.rate = e.voice.speed;
            void voice.speak(e.metin, e.voice);
          };
          say(20);
          break;
        }
      }
    }, setConnected);
  }, [device, play, playOpening, runPlayer, mock]);

  // ---- Pano ----
  const loadDashboard = useCallback(() => {
    getDashboard()
      .then(setDash)
      .catch(() => { /* paneller "veri alınamadı" der */ })
      .finally(() => setDashTried(true));
  }, []);
  useEffect(loadDashboard, [loadDashboard]);

  // Sekme arka plandayken (ya da pencere başka bir pencerenin altındayken) Chrome animasyon zaman çizelgesini
  // durduruyor: giriş animasyonları %60 opaklıkta donup kalıyordu ("detaylı özeti aç" ve çipler soluk görünüyordu).
  // Sayfa görünür olunca yarıda kalan sonlu animasyonları bitir ve kaçırılmış olabilecek pano güncellemesini al.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      for (const a of document.getAnimations()) {
        const end = a.effect?.getComputedTiming().endTime;
        if (a.playState === 'running' && typeof end === 'number' && Number.isFinite(end)) a.finish();
      }
      loadDashboard();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadDashboard]);

  // İlk sesin ne zaman çalmaya başladığı (istemci ölçümü sunucu loguna da gider) ve yedeğe düşme bildirimi
  useEffect(() => {
    voice.onPlay = () => {
      if (t0Ref.current === null) return;
      const ms = performance.now() - t0Ref.current;
      t0Ref.current = null;
      console.info(`[zaman] ilk ses çalmaya başladı · ${Math.round(ms)} ms`);
      metric('ilk ses çalmaya başladı', ms);
    };
    voice.onFallback = reason => flash(`Jarvis'in sesi alınamadı: ${reason}. Bu cevap bilgisayarın kendi sesiyle okunuyor.`);
  }, []);

  // ---- Gönderme ----
  const submit = async (text: string, image?: string) => {
    const t = text.trim();
    if (!t && !image) return;
    if (!image && EL_CLOSE.test(t)) { setInput(''); setInterim(''); setCore('idle'); setHands(null); return; }
    if (!image && EL_OPEN.test(t)) { voice.unlock(); setInput(''); setInterim(''); setCore('idle'); setHands(h => h ?? 'kamera'); return; }
    // Kitaplık taraması El Kontrolü'nün kamerasıyla yapılır (kapalıysa açılır)
    if (!image && KITAPLIK_TARA.test(t)) {
      voice.unlock(); setInput(''); setInterim('');
      setHands(h => h ?? (KITAPLIK_DEMO ? 'demo' : 'kamera'));
      setScanSig(n => n + 1);
      speakLine('Kitaplığınızı tarıyorum efendim.');
      return;
    }
    // Gezegen dönüştür (yalnızca El Kontrolü açıkken; modele gitmez, anında)
    const gm = !image && handsRef.current ? GEZEGEN_KOMUT.exec(t) : null;
    if (gm) {
      setInput(''); setInterim(''); setCore('idle');
      setPlanetCmd(c => ({ tur: GEZEGEN_ADI[gm[1].toLocaleLowerCase('tr')], n: (c?.n ?? 0) + 1 }));
      return;
    }
    // Açık kitabı adlandır (adı okunamamış sırtlar için): ad yazılır, sunucu kapağı ve Jarvis sayfalarını doldurur
    const an = !image && openBook.current ? KITABIN_ADI.exec(t) : null;
    if (an && openBook.current) {
      voice.unlock(); setInput(''); setInterim('');
      const ad = an[3].trim();
      patchBook(openBook.current.id, { ad })
        .then(() => speakLine('Tamamdır efendim, ekliyorum.'))
        .catch(e => flash(`Kitap adlandırılamadı: ${e.message}`));
      return;
    }
    // Açık kitaba not/alıntı
    const nm = !image && openBook.current ? KITABA_NOT.exec(t) : null;
    if (nm && openBook.current) {
      voice.unlock(); setInput(''); setInterim('');
      const alinti = /alıntı/i.test(nm[3]);
      const metin = nm[4].trim().replace(/[.。]+$/, '');
      addNote(openBook.current.id, metin, alinti ? 'alinti' : 'not')
        .then(() => speakLine(alinti ? 'Alıntıyı ekledim efendim.' : 'Not aldım efendim.'))
        .catch(e => flash(`Not eklenemedi: ${e.message}`));
      return;
    }
    // Açık kitabın özeti: modele gitmeden, hazır özeti seçili sesle oku
    if (!image && openBook.current && BUNU_OZETLE.test(t)) {
      voice.unlock(); setInput(''); setInterim('');
      readBook(openBook.current);
      return;
    }
    voice.unlock(); // kullanıcı hareketi içinde sesi aç
    stopPlayback();
    setVideo(null); // yeni soru: açık video kapanır
    setInput('');
    setInterim('');
    setTelemetry([]);
    setCore('thinking');
    setSceneIdx(-1); sceneIdxRef.current = -1;
    t0Ref.current = performance.now();
    try {
      await sendChat(t, device, image);
    } catch (e: any) {
      setCore('idle');
      setTelemetry(['hata: ' + e.message]);
    }
  };

  // Web Speech API yalnızca yedek (iPhone'da güvenilir değil).
  const startWebSpeech = () => {
    const rec = createRecognizer({
      continuous: true,
      onInterim: setInterim,
      onFinal: t => submit(t),
      onEnd: () => setCore(c => (c === 'listening' ? 'idle' : c)),
      onError: m => { setTelemetry([`mikrofon: ${m}`]); setCore('idle'); },
    });
    if (!rec) { setCore('idle'); flash('Bu tarayıcıda ses tanıma yok, yazarak sorabilirsiniz.'); return; }
    recRef.current = rec;
    setInterim('');
    setCore('listening');
    rec.start();
  };

  // Asıl yol: mikrofon kaydı → RouteLLM ile yazıya çevirme. Kullanıcı mikrofona (ya da boşluğa) tekrar basana kadar
  // açık kalır: uzun konuşmada düşünmek için verilen aralar kaydı kesmez.
  const onLiveEvent = (e: LiveEvent) => {
    switch (e.type) {
      case 'hazir': setCore('listening'); setInterim(''); setTelemetry(['⚡ canlı sohbet açık · konuşun (bitirmek için mikrofona basın)']); break;
      case 'yazi':
        if (e.kim === 'sen') { liveHeardRef.current += e.metin; setInterim(liveHeardRef.current); }
        else setPreCaption(c => (c + e.metin).slice(-220));
        break;
      case 'gorev': setCore('thinking'); setTelemetry(t => [...t.slice(-4), `görev: ${e.metin}`]); break;
      case 'konusuyor': setCore('speaking'); break;
      case 'tur_bitti': liveHeardRef.current = ''; setInterim(''); setTimeout(() => setPreCaption(''), 2500); setCore(c => (liveVoiceRef.current?.active ? 'listening' : c)); break;
      case 'hata':
      case 'kapandi': {
        const wasOpen = liveVoiceRef.current?.active;
        liveVoiceRef.current?.stop(); liveVoiceRef.current = null;
        setCore('idle'); setInterim(''); setPreCaption('');
        if (e.type === 'hata') { liveFailedRef.current = true; flash(`${e.metin} · normal mikrofona geçildi`); }
        else if (wasOpen && e.neden) flash(`Canlı sohbet kapandı: ${e.neden}`);
        break;
      }
    }
  };
  const toggleLive = () => {
    if (liveVoiceRef.current?.active) { liveVoiceRef.current.stop(); liveVoiceRef.current = null; setCore('idle'); setInterim(''); setPreCaption(''); return; }
    stopPlayback(); setVideo(null); convRef.current?.suspend();
    liveHeardRef.current = '';
    const lv = new LiveVoice(onLiveEvent);
    liveVoiceRef.current = lv;
    setCore('thinking'); setTelemetry(['⚡ canlı sohbet bağlanıyor…']);
    lv.start().catch(err => onLiveEvent({ type: 'hata', metin: String(err?.message ?? err) }));
  };

  const toggleMic = async () => {
    voice.unlock();
    // Canlı mod: tek dokunuşla açılır/kapanır; bu oturumda açılamadıysa normal kayıt
    // Söze girme ile açılan kayıt canlı modu başlatmaz: doğrudan kayıt olur
    const kesmeKaydi = kesmeTetikteRef.current;
    if (!kesmeKaydi && ((canliMod && !liveFailedRef.current) || liveVoiceRef.current?.active)) { toggleLive(); return; }
    if (core === 'listening') { recRef.current?.stop(); return; }
    // Sohbet modu açıksa elle kayıt sürerken onun dinlemesi susar (tarayıcıda aynı anda tek ses tanıma)
    convRef.current?.suspend();
    stopPlayback();
    setVideo(null); // mikrofon videonun sesini duymasın
    if (!recorderSupported()) return startWebSpeech();
    setInterim('');
    setCore('listening');
    // Yedek: kayıt sürerken tarayıcının kendi ses tanıması da dinler (masaüstü Chrome/Edge). Sunucudaki ses tanıma
    // hata verir ya da boş dönerse onun duyduğu kullanılır; ara sonuçlar ekranda canlı görünür. iPhone'da kapalı
    // (orada güvenilir değil ve kayıtla çakışabiliyor).
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let webText = '';
    let sideDone: () => void = () => {};
    const sideEnded = new Promise<void>(r => { sideDone = r; });
    const side = ios ? null : createRecognizer({
      continuous: true,
      onInterim: t => { if (t) setInterim(t); },
      onFinal: t => { webText = t; },
      onEnd: () => sideDone(),
      onError: () => sideDone(),
    });
    try { side?.start(); } catch { sideDone(); }
    if (!side) sideDone();
    /** Tarayıcı tanımasının son sözünü bekle (en çok 1,2 sn) */
    const sideText = async () => { try { side?.stop(); } catch { /* zaten bitti */ } await Promise.race([sideEnded, new Promise(r => setTimeout(r, 1200))]); return webText.trim(); };
    try {
      recRef.current = await startRecording({
        sendSilent: true,
        manual: true,
        maxMs: 10 * 60_000, // emniyet: 10 dk (Ayarlar'da seçilen mikrofon; alkış dinleyicisinin akışı değil)
        onStop: async (blob, info) => {
          recRef.current = null;
          setTimeout(() => { convRef.current?.resume(); convRef.current?.begin(); }, 300);
          const backup = sideText();
          // Mikrofondan neredeyse hiç ses gelmediyse kaydı göndermeye değmez; sebebini söyle (eskiden sessizce kapanıyordu)
          if ((!blob || info.peak < 0.004) && !(await backup)) {
            setInterim('');
            setCore(c => (c === 'listening' ? 'idle' : c));
            if (info.peak < 0.004) {
              // Hoparlör/kulaklık takılınca Windows girişi değiştirebiliyor: çalışan başka bir mikrofon aranır ve seçilir
              const alt = await findWorkingMic().catch(() => null);
              if (alt) { flash(`Mikrofon ses vermiyordu; "${alt.ad}" girişine geçtim. Tekrar konuşun.`); speakLine('Mikrofonu değiştirdim efendim, tekrar söyler misiniz?'); return; }
            }
            flash(info.peak < 0.004
              ? 'Mikrofondan ses gelmiyor. Hoparlörü/kulaklığı bilgisayarın mikrofonlu kulaklık girişine taktıysanız Windows dahili mikrofonu kapatmış olabilir: açılan "Hangi cihazı taktınız?" penceresinde "Kulaklık" (mikrofonsuz) seçin ya da hoparlörü arka çıkışa takın. Windows → Ayarlar → Ses → Giriş\'ten de mikrofonu seçebilirsiniz.'
              : 'Sizi duyamadım efendim.');
            return;
          }
          setInterim('anlıyorum…');
          let text = '';
          let err = '';
          try { text = blob ? await stt(blob, info.ms) : ''; } catch (e: any) { err = e.message; }
          const web = await backup;
          // Sunucu tanıyamadıysa ya da tarayıcının duyduğundan çok daha uzun (uydurma) bir metin döndüyse tarayıcınınki
          const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
          if (!text || (web && words(text) > words(web) * 2 + 5)) text = web || text;
          setInterim('');
          // Söze girme kaydı Jarvis'in kendi sesini yakaladıysa (yankı) cevap verilmez
          if (kesmeKaydi && text && isEcho(text, [preCaptionRef.current, liveRef.current?.scenes[sceneIdxRef.current]?.ses ?? ''].filter(Boolean))) { setCore('idle'); return; }
          if (text) submit(text);
          else {
            setCore('idle');
            flash(err ? `Ses yazıya çevrilemedi: ${err}` : info.heard ? 'Sizi duyamadım efendim.' : 'Sizi duyamadım; mikrofon sesi düşük olabilir, biraz daha yakından konuşun.');
          }
        },
      });
      setInterim('dinliyorum… (bitirince mikrofona tekrar basın)');
      // Bilgisayarın kendi sesini kaydeden giriş (Stereo Karışımı vb.) seçiliyse Jarvis kullanıcıyı değil çalan sesi duyar
      const lbl = micInfo()?.label ?? '';
      if (lastMicSwitch) { flash(`🎙️ "${lastMicSwitch.eski}" bir mikrofon değildi; "${lastMicSwitch.yeni}" mikrofonuna geçildi.`); clearMicSwitch(); }
      else if (suspiciousMic(lbl)) flash(`Dikkat: "${lbl}" bir mikrofon değil ve başka mikrofon bulunamadı. Mikrofonunuzun takılı olduğunu kontrol edin (Ayarlar → Mikrofon · test).`);
    } catch {
      // Mikrofon izni yok ya da kayıt başlamadı: Web Speech yedeğini dene.
      try { side?.stop(); } catch { /* yok */ }
      setCore('idle');
      startWebSpeech();
    }
  };

  /** Modele gitmeden tek bir cümleyi seçili sesle söyle (altyazıyla). delay: önce çalan efekt sesi bitsin. */
  const speakLine = (text: string, delay = 0) => {
    if (!voiceSel) return;
    const my = ++playToken.current;
    setSceneIdx(-1); sceneIdxRef.current = -1;
    setPreCaption(text);
    setCore('speaking');
    voice.rate = voiceSel.speed;
    voice.beginReply();
    setTimeout(() => {
      if (playToken.current !== my) return;
      voice.speak(text, voiceSel).then(() => {
        if (playToken.current !== my) return;
        setPreCaption('');
        setCore('idle');
      });
    }, delay);
  };

  // =================================================================== Sohbet modu (ChatGPT sesli sohbeti gibi)
  // "Merhaba Jarvis" / "Selam" ile uyanır, cevaptan sonra yeniden dinler; Jarvis konuşurken söze girilirse durur,
  // soruyu cevaplar, sonra kaldığı yerden devam etmeyi önerir ("devam et" her zaman kaldığı yerden sürdürür).
  const convPref = (k: string, d: boolean) => { try { const v = localStorage.getItem(`jarvis.sohbet.${k}`); return v === null ? d : v === '1'; } catch { return d; } };
  const convSupported = Conversation.supported() && !/iPad|iPhone|iPod/.test(navigator.userAgent);
  const [convOn, setConvOn] = useState(() => convSupported && convPref('acik2', false));
  const [convBarge, setConvBarge] = useState(() => convPref('soze', true));
  const [convBare, setConvBare] = useState(() => convPref('selam', true));
  const [convState, setConvState] = useState<ConvState>('kapali');
  /** Mikrofondan son duyulan (sorun giderme: Jarvis beni duyuyor mu) */
  const [, setConvHeard] = useState('');
  const heardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const convRef = useRef<Conversation | null>(null);
  /** Söze girilen cevap ve sahnesi: "devam et" buradan sürer */
  const interruptedRef = useRef<{ l: Live; i: number } | null>(null);
  /** Araya giren soru cevaplanınca "kaldığım yerden devam edeyim mi?" sorulsun */
  const askResumeRef = useRef(false);
  /** "Devam edeyim mi?" sorusunun cevabı bekleniyor */
  const awaitingResumeRef = useRef(false);
  const saveConvPref = (k: string, v: boolean) => { try { localStorage.setItem(`jarvis.sohbet.${k}`, v ? '1' : '0'); } catch { /* yok say */ } };

  const resumeInterrupted = () => {
    const it = interruptedRef.current;
    interruptedRef.current = null;
    awaitingResumeRef.current = false;
    askResumeRef.current = false;
    if (!it) return false;
    liveRef.current = it.l;
    syncReply(it.l);
    runPlayer(it.l, Math.max(0, it.i));
    return true;
  };

  const convHandlers = useRef({
    onWake: (_rest: string) => {},
    onUtterance: (_t: string) => {},
    onInterrupt: () => {},
  });
  convHandlers.current.onWake = (rest: string) => {
    lastActive.current = Date.now();
    if (wstateRef.current !== 'awake') { postWake('ses: merhaba Jarvis', rest || undefined).catch(() => {}); if (rest) setTimeout(() => submit(rest), 6500); return; }
    if (rest) { submit(rest); return; }
    const hi = ['Buyurun efendim.', 'Dinliyorum efendim.', 'Evet efendim?', 'Sizi dinliyorum.'];
    speakLine(hi[Math.floor(Math.random() * hi.length)]);
  };
  /** Yalnız gerçek bir cevap okunurken kaldığı yer saklanır (tek cümlelik selamlaşmada değil) */
  const saveInterrupted = () => {
    const l = liveRef.current;
    if (l && coreRef.current === 'speaking' && sceneIdxRef.current >= 0 && sceneIdxRef.current < l.scenes.length) {
      interruptedRef.current = { l, i: sceneIdxRef.current };
      askResumeRef.current = true;
    }
  };
  convHandlers.current.onInterrupt = () => {
    saveInterrupted();
    stopPlayback();
    setCore('listening');
    setInterim('dinliyorum…');
    // Söze girip bir şey söylenmezse "dinliyorum"da takılı kalmasın
    setTimeout(() => { if (coreRef.current === 'listening' && !recRef.current) { setCore('idle'); setInterim(''); } }, 9000);
  };
  convHandlers.current.onUtterance = (text: string) => {
    lastActive.current = Date.now();
    setInterim('');
    const intent = classify(text);
    if (intent === 'devam' || (awaitingResumeRef.current && intent === 'evet')) {
      if (!resumeInterrupted()) speakLine('Devam edecek bir konuşmamız yok efendim, ne sormak istersiniz?');
      return;
    }
    if (awaitingResumeRef.current && intent === 'hayir') {
      interruptedRef.current = null; awaitingResumeRef.current = false;
      speakLine('Peki efendim.');
      return;
    }
    if (intent === 'dur') { stopPlayback(); setCore('idle'); return; }
    if (intent === 'kapat') { speakLine('Sohbet modunu kapattım efendim. Açmak için Ayarlardan açabilirsiniz.'); setTimeout(() => { setConvOn(false); saveConvPref('acik2', false); }, 2500); return; }
    if (intent === 'bitir') {
      convRef.current?.end();
      interruptedRef.current = null; awaitingResumeRef.current = false; askResumeRef.current = false;
      speakLine('Rica ederim efendim. İhtiyacınız olursa "Merhaba Jarvis" demeniz yeterli.');
      return;
    }
    awaitingResumeRef.current = false;
    askResumeRef.current = !!interruptedRef.current;
    submit(text);
  };

  // ---- Sıra dinleme: sohbetteyken Jarvis susunca kayıt kendiliğinden başlar, kullanıcı susunca biter ----
  // Tarayıcının sürekli ses tanıması bazı bilgisayarlarda hiç sonuç vermiyor (yanlış varsayılan mikrofon, tarayıcı);
  // bu yüzden kullanıcının sırası mikrofon düğmesiyle aynı yoldan alınır: seçili mikrofon → kayıt → sunucuda yazıya.
  const turnRef = useRef<{ stop(): void } | null>(null);
  /** Son sıranın dökümü (Ayarlar → Sohbet modu): kayıt süresi, ses duyuldu mu, en yüksek seviye, yazıya çevrilen */
  const lastTurnRef = useRef<{ sn: number; duyuldu: boolean; tepe: number; metin: string; hata: string } | null>(null);
  const emptyTurns = useRef(0);
  const listenTurn = async () => {
    const c = convRef.current;
    if (!c || !c.active || turnRef.current || recRef.current || coreRef.current !== 'idle' || !recorderSupported()) return;
    c.suspend();
    setCore('listening');
    setInterim('🟢 dinliyorum… konuşun (bitirince susun ya da simgeye dokunun)');
    // Canlı gösterge: mikrofon seviyesi ve geçen süre (sorun giderme: kayıt bitiyor mu, ses geliyor mu)
    const tStart = performance.now();
    let lvMax = 0;
    const bars = (v: number) => '▮'.repeat(Math.round(Math.min(1, v) * 8)).padEnd(8, '▯');
    let lastUi = 0;
    try {
      turnRef.current = await startRecording({
        silenceMs: 1100,
        noSpeechMs: 9000,
        maxMs: 25_000,
        sendSilent: true,
        onLevel: lv => {
          if (lv > 0.08) lastActive.current = Date.now();
          lvMax = Math.max(lvMax * 0.9, lv);
          const now = performance.now();
          if (now - lastUi > 200) { lastUi = now; setInterim(`🟢 dinliyorum ${bars(lvMax)} ${Math.round((now - tStart) / 1000)} sn · bitirince susun ya da simgeye dokunun`); }
        },
        onStop: async (blob, info) => {
          turnRef.current = null;
          const cc = convRef.current;
          cc?.resume();
          const turn = { sn: Math.round(info.ms / 100) / 10, duyuldu: info.heard, tepe: Math.round(info.peak * 1000) / 1000, metin: '', hata: '' };
          lastTurnRef.current = turn;
          // Kısık masaüstü mikrofonlarında konuşma algılanmayabilir: biraz ses varsa yine de yazıya çevrilir
          const something = !!blob && (info.heard || info.peak >= 0.02);
          if (!something) {
            setInterim('');
            emptyTurns.current++;
            if (emptyTurns.current >= 2) {
              emptyTurns.current = 0;
              cc?.end();
              flash(info.peak < 0.004 ? 'Mikrofondan ses gelmiyor: Ayarlar → Mikrofon · test ile mikrofonu seçin.' : 'Sohbet beklemede: simgeye dokunun ya da "Merhaba Jarvis" deyin.');
            }
            setCore(cs => (cs === 'listening' ? 'idle' : cs));
            return;
          }
          emptyTurns.current = 0;
          setInterim('anlıyorum…');
          let text = '';
          try { text = blob ? await stt(blob, info.ms) : ''; } catch (e: any) { turn.hata = String(e?.message || e); flash(`Ses yazıya çevrilemedi: ${e.message}`); }
          turn.metin = text;
          setInterim('');
          if (!text.trim()) { flash('Sizi anlayamadım efendim, tekrar söyler misiniz?'); setCore(cs => (cs === 'listening' ? 'idle' : cs)); return; }
          setConvHeard(text);
          cc?.touched();
          convHandlers.current.onUtterance(text);
          setCore(cs => (cs === 'listening' ? 'idle' : cs));
        },
      });
    } catch (e: any) {
      c.resume();
      setCore(cs => (cs === 'listening' ? 'idle' : cs));
      setInterim('');
      flash(`Mikrofon açılamadı: ${e?.message || e}`);
    }
  };
  const listenTurnRef = useRef(listenTurn);
  listenTurnRef.current = listenTurn;
  // Sohbetteyken Jarvis boşa çıkınca (konuşma bitti, araya giren komut bitti) sırayı dinle
  useEffect(() => {
    if (!convOn || core !== 'idle') return;
    const t = setTimeout(() => { if (coreRef.current === 'idle' && convRef.current?.active) listenTurnRef.current(); }, 450);
    return () => clearTimeout(t);
  }, [core, convOn, convState]);
  // Sohbet modu kapanırsa ya da sohbet biterse açık kayıt kapanır
  useEffect(() => { if (!convOn) { turnRef.current?.stop(); turnRef.current = null; } }, [convOn]);

  // Motor bir kez kurulur; kancalar güncel durumu ref'lerden okur
  useEffect(() => {
    if (!convOn) { convRef.current?.stop(); convRef.current = null; setConvState('kapali'); return; }
    const c = new Conversation({
      speaking: () => coreRef.current === 'speaking' || voice.isPlaying(),
      thinking: () => coreRef.current === 'thinking',
      spokenTexts: () => {
        const l = liveRef.current, i = sceneIdxRef.current;
        return [preCaptionRef.current, l?.scenes[i]?.ses ?? '', l?.scenes[i - 1]?.ses ?? '', l?.scenes[i + 1]?.ses ?? ''].filter(Boolean);
      },
      onWake: r => convHandlers.current.onWake(r),
      onUtterance: t => convHandlers.current.onUtterance(t),
      onInterrupt: () => convHandlers.current.onInterrupt(),
      onHeard: t => {
        setConvHeard(t);
        if (heardTimer.current) clearTimeout(heardTimer.current);
        heardTimer.current = setTimeout(() => setConvHeard(''), 5000);
      },
      onState: (st, heard) => {
        setConvState(st);
        if (st === 'hata') flash(`Sohbet modu: ${heard}. Tarayıcıda mikrofon izni verin.`);
        else if (heard && (st === 'dinliyor' || st === 'uyandirma')) setInterim(heard);
      },
    });
    c.bargeIn = convBarge;
    c.bareGreeting = convBare;
    convRef.current = c;
    c.start();
    // Tarayıcı ses çalmak için bir dokunuş ister: ilk tıklamada sesin kilidi açılır
    const unlock = () => voice.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => { window.removeEventListener('pointerdown', unlock); c.stop(); if (convRef.current === c) convRef.current = null; };
  }, [convOn]);
  useEffect(() => { if (convRef.current) { convRef.current.bargeIn = convBarge; convRef.current.bareGreeting = convBare; } }, [convBarge, convBare]);

  // ---------------------------------------------------------------- Söze girme (ses seviyesiyle kesme)
  // Sohbet modunun kendi söze girmesi (Web Speech) açıkken o çalışır; bu dedektör yalnız sohbet modu kapalıyken ya da
  // söze girme kapalıyken devreye girer. Jarvis konuşurken mikrofon yankı iptaliyle dinlenir; kullanıcının sesi
  // sürekli eşiği aşarsa cevap susturulur ve kullanıcının sözü dinlenmeye alınır.
  // Telefon ve tabletde varsayılan kapalı: mobil cihazlarda yankı iptali açık mikrofon çıkışı kısıp ahizeye yönlendirebilir
  const [kesmeOn, setKesmeOn] = useState(() => convPref('kesme', !/iPad|iPhone|iPod|Android/i.test(navigator.userAgent)));
  const [kesmeHas, setKesmeHas] = useState<Hassasiyet>(() => { try { const v = localStorage.getItem('jarvis.kesme.hassas'); return v === 'dusuk' || v === 'yuksek' ? v : 'orta'; } catch { return 'orta'; } });
  const kesmeTetikRef = useRef<() => void>(() => {});
  const kesmeTetikteRef = useRef(false);
  kesmeTetikRef.current = () => { stopPlayback(); kesmeTetikteRef.current = true; try { void toggleMic(); } finally { kesmeTetikteRef.current = false; } };
  // Canlı oturumda (Gemini Live) söze girmeyi o kendisi yapar: burada dinlenmez
  const kesmeAktif = core === 'speaking' && kesmeOn && !(convOn && convBarge) && !liveVoiceRef.current?.active;
  useEffect(() => {
    if (!kesmeAktif) return;
    let durdu = false;
    let akis: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let zamanlayici: ReturnType<typeof setInterval> | null = null;
    const temizle = () => {
      durdu = true;
      if (zamanlayici) clearInterval(zamanlayici);
      akis?.getTracks().forEach(t => t.stop());
      ctx?.close().catch(() => {});
    };
    const dedektor = new KesmeDedektoru({ hassasiyet: kesmeHas });
    (async () => {
      try {
        // Yankı iptali açık: Jarvis'in kendi sesi mikrofona geri dönmesin. Otomatik kazanç kapalı: seviye ölçümü bozulmasın.
        akis = await navigator.mediaDevices.getUserMedia({ audio: micConstraints({ echoCancellation: true, noiseSuppression: true, autoGainControl: false }) });
        if (durdu) { temizle(); return; }
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new AC();
        if (ctx.state !== 'running') await ctx.resume().catch(() => {});
        const analiz = ctx.createAnalyser();
        analiz.fftSize = 1024;
        ctx.createMediaStreamSource(akis).connect(analiz);
        const tampon = new Uint8Array(analiz.fftSize);
        const rmsOf = (): number => {
          analiz.getByteTimeDomainData(tampon);
          let s = 0;
          for (let i = 0; i < tampon.length; i++) { const v = (tampon[i] - 128) / 128; s += v * v; }
          return Math.sqrt(s / tampon.length);
        };
        const t0 = performance.now();
        zamanlayici = setInterval(() => {
          // Bu cihazda ses çalmıyorsa (ör. tablet, Jarvis'in sesi başka cihazda) hiçbir şey ölçülmez: yankı yok
          if (!voice.isPlaying()) { dedektor.reset(); return; }
          // voice.level() 3,2 katıyla ölçeklenmiş bir değer: ham RMS'e yaklaşık çevrilir
          const cikis = voice.level() / 3.2;
          if (dedektor.feed(rmsOf(), cikis, performance.now() - t0)) {
            temizle();
            kesmeTetikRef.current();
          }
        }, 50);
      } catch {
        // Mikrofon yok ya da izin verilmedi: kesme olmaz, Jarvis cevabını bitirir
        temizle();
      }
    })();
    return temizle;
  }, [kesmeAktif, kesmeHas]);

  // Jarvis konuşmayı bitirince: dinleme süresi yeniden başlar; araya giren soru cevaplandıysa devam önerisi
  const prevCore = useRef(core);
  useEffect(() => {
    const was = prevCore.current;
    prevCore.current = core;
    const c = convRef.current;
    if (!c) return;
    if (was === 'speaking' && core === 'idle') {
      c.spokeEnded();
      if (askResumeRef.current && interruptedRef.current && c.active) {
        askResumeRef.current = false;
        awaitingResumeRef.current = true;
        speakLine('Kaldığım yerden devam etmemi ister misiniz efendim?');
      }
    } else c.touched();
  }, [core]);

  /** Yüz kilidi: seçili sesle tek cümle. Sesi sunucuda önceden hazır (server/src/scripted.ts YUZ_KILIDI ile aynı metin).
   *  En fazla dakikada bir; Jarvis başka bir şey anlatıyorsa araya girmez. */
  const faceGreetAt = useRef(0);
  const onFaceLock = () => {
    const now = Date.now();
    if (now - faceGreetAt.current < 60_000 || coreRef.current !== 'idle' || !voiceSel) return;
    faceGreetAt.current = now;
    // Kilit sesinin (iki bip) bitmesini bekle, sonra konuş
    speakLine('Yüz tanındı. Hoş geldiniz efendim, tam yetki verildi.', 350);
  };

  /** Kitap açıkken 👍 ya da "bunu özetle": özeti seçili sesle oku */
  const readBook = (k: Kitap) => {
    if (k.ozet) speakLine(k.ozet);
    else speakLine(k.ad ? `${k.ad} için henüz bir özetim yok efendim.` : 'Bu kitabın adını bilmiyorum efendim.');
  };
  const onScanDone = (r: { bulunan: number; belirsiz: number; hata?: string }) => {
    if (r.hata) speakLine('Kitaplığı tarayamadım efendim. Ayrıntı ekranda.');
    else speakLine(`${r.bulunan} kitap tanıdım efendim${r.belirsiz ? `, ${r.belirsiz} tanesinin sırtını okuyamadım` : ''}.`);
  };

  /** El kontrolünde basılı tutma tamamlandı */
  const onHandAction = (k: Kontrol) => {
    const e = k.eylem;
    if (e.tip === 'komut') submit(e.metin);
    else if (e.tip === 'sustur') stopPlayback();
    else if (e.tip === 'isik') {
      const d = homeRef.current?.devices.find(x => x.id === e.id);
      homeAct(e.id, { islem: d?.tur === 'isik' && d.acik ? 'kapat' : 'ac' });
    }
  };
  // Yüz mimikleri (El Kontrolü kamerası): KAFA kılavuzundaki gibi
  const mimikSoruRef = useRef(0);
  const onMimic = (m: string) => {
    if (m === 'gulumse') { const l = ['Gülümsemeniz güzel efendim.', 'Keyfiniz yerinde görünüyor efendim.', 'Bu enerjiyle bugün çok iş çıkar efendim.']; speakLine(l[Math.floor(Math.random() * l.length)]); }
    else if (m === 'evet') {
      if (Date.now() - mimikSoruRef.current < 8000) {
        mimikSoruRef.current = 0;
        defterIslem({ islem: 'gorev_bitti', no: 1 }).then(r => { if (r.bitti) { flash(`✓ Bitti: ${r.bitti}`); speakLine(`Tamamdır, ${r.bitti} bitti olarak işaretlendi.`); } else flash('Açık iş yok'); }).catch(() => {});
      } else getDefter().then(d => {
        const ilk = d?.gunun_3_isi?.[0];
        if (!ilk) return flash('Bugün açık iş yok');
        mimikSoruRef.current = Date.now();
        speakLine(`${ilk.replace(/ \(gecikti\)$/, '')} bitti mi efendim? Bittiyse başınızı bir daha sallayın.`);
      }).catch(() => {});
    }
    else if (m === 'hayir') { mimikSoruRef.current = 0; stopPlayback(); }
    else if (m === 'kas') { if (core === 'idle') toggleMic(); }
    else if (m === 'esne') speakLine('Kısa bir mola ister misiniz efendim?');
    else if (m === 'uzak') stopPlayback();
  };
  const toggleHands = () => { voice.unlock(); setHands(h => (h ? null : 'kamera')); };

  // Kamera / galeri: Jarvis'in "gözü"
  /** Ses dosyası (ya da ses içeren video) Jarvis'e verilince: temizlenip VoiceStudio'da klonlanır, Jarvis'in sesi olur */
  const isAudioFile = (f: File) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac|wma|webm)$/i.test(f.name);
  const onVoiceFile = async (f: File) => {
    if (f.size > 60 * 1024 * 1024) return flash('Ses dosyası çok büyük (en fazla 60 MB; 10-30 saniyelik net bir kayıt yeterli).');
    flash('Ses temizleniyor ve klonlanıyor… (birkaç saniye)');
    try {
      const r = await cloneVoice(f);
      flash(`Yeni ses hazır: ${r.profil.name}${r.profil.temizlendi ? ' (gürültü temizlendi)' : ''}`);
      setTimeout(() => speakLine('Yeni sesim bu efendim. Nasıl buldunuz?'), 400);
    } catch (e: any) {
      flash(e.message);
    }
  };
  /** Diğer dosyalar (PDF, Word, Excel, video, zip…): bilgisayara kaydedilir, Jarvis'e "incele" diye söylenir */
  const onDocs = async (files: File[]) => {
    const yollar: string[] = [];
    for (const [i, f] of files.entries()) {
      try {
        const r = await uploadFile(f, p => flash(`${files.length > 1 ? `${i + 1}/${files.length} · ` : ''}${f.name} yükleniyor… %${Math.round(p * 100)}`));
        // Telefon rehberi: kişiler Jarvis'e alındı, yapay zekaya gönderilmez
        if (r.rehber) { flash(`📇 Rehber yüklendi: ${r.rehber.eklenen} yeni${r.rehber.guncellenen ? `, ${r.rehber.guncellenen} güncellendi` : ''} · toplam ${r.rehber.toplam} kişi. "Bilal'i ara" diyebilirsiniz.`); continue; }
        yollar.push(r.yol);
      } catch (e: any) {
        flash(`${f.name}: ${e.message}`);
      }
    }
    if (!yollar.length) return;
    flash(`${yollar.length} dosya bilgisayara kaydedildi (İndirilenler › Jarvis-Gelen)`);
    const ne = input.trim() || (yollar.length > 1 ? 'Bunlara bak ve kısaca ne olduklarını söyle.' : 'Ne olduğuna bak ve kısaca özetle.');
    submit(`Sana dosya gönderdim: ${yollar.join(', ')}. ${ne}`);
  };
  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (f.type.startsWith('image/')) return onPhoto(f);
    if (isAudioFile(f) && confirm('Bu ses kaydını Jarvis\'in sesi yapayım mı?\n\nTamam: sesim olsun · İptal: dosya olarak kaydet')) return onVoiceFile(f);
    onDocs([f]);
  };
  const onFiles = (list: FileList | null | undefined) => {
    const files = [...(list ?? [])];
    if (files.length <= 1) return onFile(files[0]);
    onDocs(files);
  };
  // Dosyayı Jarvis penceresine sürükleyip bırakma: ses → klon ses, resim → "Bu ne?"
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const fl = e.dataTransfer?.files;
      if (!fl?.length) return;
      e.preventDefault();
      voice.unlock();
      onFilesRef.current(fl);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);

  const onPhoto = async (f: File | undefined) => {
    if (!f) return;
    try {
      // Belge fotoğraflarındaki küçük yazılar okunabilsin diye 2048 piksel (kitaplık fotoğraflarıyla aynı düzey)
      const img = await shrinkImage(f, 2048, 0.88);
      submit(input.trim() || 'Bu ne?', img);
    } catch (e: any) {
      flash(e.message);
    }
  };

  // ---- Ayarlar → Ses ----
  useEffect(() => {
    if (drawer !== 'ayarlar') return;
    getVoices().then(r => { setVoices(r.voices); setElevenUse(r.eleven); }).catch(() => setVoices([]));
    const load = () => setBVoices(voice.browserVoices());
    load();
    if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = load;
  }, [drawer]);

  const chooseVoice = async (sel: VoiceSel, label: string) => {
    try {
      await saveSettings({ voice: sel });
      flash(`Seslendiren: ${label} · tüm cihazlarda güncellendi`);
    } catch (e: any) {
      flash(e.message);
    }
  };
  const previewVoice = (id: string) => {
    previewRef.current?.pause();
    voice.stop();
    const a = new Audio(previewUrl(id));
    previewRef.current = a;
    a.play().catch(() => flash('Önizleme çalınamadı'));
  };
  // Hız kaydırıcısı: bırakınca kaydet (tüm cihazlarda bir sonraki cevaptan geçerli)
  useEffect(() => {
    if (speedDraft === null || !voiceSel || speedDraft === voiceSel.speed) return;
    const t = setTimeout(() => {
      saveSettings({ voice: { ...voiceSel, speed: speedDraft } })
        .then(() => flash(`Konuşma hızı ${speedDraft.toLocaleString('tr-TR')}× · tüm cihazlarda güncellendi`))
        .catch(e => flash(e.message));
    }, 450);
    return () => clearTimeout(t);
  }, [speedDraft, voiceSel]);

  // Masaüstünde boşluk tuşu = bas-konuş (yazı alanı odakta değilken). Çekim kolaylığı: W = test uyanışı, S = uyku.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (videoRef.current) setVideo(null); else stopPlayback(); return; }
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyW' && !e.repeat) { postWake('test (W)'); return; }
      if (e.code === 'KeyS' && !e.repeat) { voice.unlock(); postSleep(); return; }
      if (e.code === 'KeyH' && !e.repeat) { toggleHands(); return; }
      if (wstate !== 'awake') return;
      if (e.code === 'Space') { e.preventDefault(); toggleMic(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- Uyanış: saat senkronu (bağlanınca ve dakikada bir), ekranı açık tutma ----
  useEffect(() => startClockSync(), []);
  useEffect(() => { if (connected) syncClock(); }, [connected]);
  useEffect(() => keepAwake(), []);

  // İlk dokunuş/tuş: ses bağlamını aç (alkış dinleyicisi ve karşılama buna bağlı). Bekleyen karşılama varsa çal.
  useEffect(() => {
    const onGesture = () => {
      lastActive.current = Date.now();
      voice.unlock();
      if (voice.context) setAudioReady(true);
      setSoundHint(false);
      const g = pendingGreet.current;
      if (g) { pendingGreet.current = null; g(); }
    };
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
    return () => { window.removeEventListener('pointerdown', onGesture, true); window.removeEventListener('keydown', onGesture, true); };
  }, []);

  // Boşta kalınca uyku (yalnızca bu cihaz). Jarvis konuşurken/düşünürken, çekmece ya da kalibrasyon açıkken saymaz.
  useEffect(() => {
    const id = setInterval(() => {
      const mins = wakeRef.current?.idleMinutes ?? 0;
      if (!mins || wstateRef.current !== 'awake') return;
      if (coreRef.current !== 'idle' || calibRef.current || drawerRef.current || videoRef.current || handsRef.current) { lastActive.current = Date.now(); return; }
      if (Date.now() - lastActive.current > mins * 60_000) {
        console.info(`[uyanış] ${mins} dk boşta: uyku modu`);
        enterSleep();
      }
    }, 5000);
    return () => clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const drawerRef = useRef(drawer);
  drawerRef.current = drawer;

  // Karşılayan cihaz: şimdiki dönemin karşılamasını önden yükle (uyanışta ağ beklemesi olmasın)
  useEffect(() => {
    if (!wake || !voiceSel || device !== wake.greeter) return;
    voice.preload(wake.greetings[periodNow()], voiceSel, undefined, undefined, true);
  }, [wake, voiceSel, device]);

  // ---- Alkış dinleyicisi: yalnızca dinleyici cihazda, uykudayken (ya da kalibrasyonda) ----
  const listening = !!wake && device === wake.listener && (calibrating || (wake.enabled && wake.mode !== 'voice' && (wstate === 'sleep' || wstate === 'attention')));
  useEffect(() => {
    if (!listening) { setMicError(null); return; }
    const ctx = voice.context;
    if (!ctx || ctx.state !== 'running') { setMicError('Alkışı dinlemek için ekrana bir kez dokunun.'); return; }
    setMicError(null);
    let alive = true;
    let quietUntil = 0;
    // Jarvis konuşurken, komut dinlenirken ve ses bittikten sonraki 600 ms boyunca analiz yok (kendi sesi tetiklemesin)
    const paused = () => {
      if (voice.isPlaying()) { quietUntil = performance.now() + 600; return true; }
      return !!commandRef.current || performance.now() < quietUntil || (wstateRef.current === 'attention' && !calibRef.current);
    };
    const cfg = wakeRef.current!;
    startClapListener(ctx, { sens: cfg.sens, rhythm: cfg.rhythmOn ? cfg.rhythm : null }, {
      onFrame: f => calibBus.sink?.onFrame?.(f),
      onClap: t => calibBus.sink?.onClap?.(t),
      onReject: r => calibBus.sink?.onReject?.(r),
      onPattern: t => {
        calibBus.sink?.onPattern?.(t);
        console.info('[uyanış] çift alkış');
        if (!calibRef.current) onDoubleClap();
      },
    }, paused)
      .then(l => { if (alive) clapRef.current = l; else l.stop(); })
      .catch(err => { console.warn('[uyanış] mikrofon açılamadı', err); setMicError('Mikrofon açılamadı: izin verin ya da dinleyici cihazı değiştirin.'); });
    return () => { alive = false; clapRef.current?.stop(); clapRef.current = null; commandRef.current?.cancel(); };
  }, [listening, audioReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Eşik ve ritim değişince dinleyiciyi yeniden başlatmadan uygula
  useEffect(() => {
    const d = clapRef.current?.detector;
    if (!d || !wake) return;
    d.sens = wake.sens;
    d.rhythm = wake.rhythmOn ? wake.rhythm : null;
  }, [wake]);

  // ---- Yalnızca "uyan Jarvis" modu: uykudayken döngüde dinle (konuşma duyulmazsa istek gitmez) ----
  const voiceLoop = !!wake && wake.enabled && wake.mode === 'voice' && device === wake.listener && wstate === 'sleep';
  useEffect(() => {
    if (!voiceLoop) return;
    const ctx = voice.context;
    if (!ctx || ctx.state !== 'running') { setMicError('Dinlemek için ekrana bir kez dokunun.'); return; }
    let alive = true;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch {
        setMicError('Mikrofon açılamadı.');
        return;
      }
      while (alive) {
        const cmd = listenForCommand({ ms: 8000, strict: true, ctx, stream: stream! });
        commandRef.current = cmd;
        const r = await cmd.result;
        commandRef.current = null;
        if (!alive) break;
        if (r.heard) console.info(`[uyanış] duyulan: "${r.heard}" · ${r.matched ? 'eşleşti' : 'eşleşmedi'}`);
        if (r.matched) { postWake(`ses (${r.via === 'webspeech' ? 'Web Speech' : 'RouteLLM'})`, r.heard); break; }
        await new Promise(res => setTimeout(res, 250));
      }
    })();
    return () => { alive = false; commandRef.current?.cancel(); stream?.getTracks().forEach(t => t.stop()); };
  }, [voiceLoop, audioReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveWake = (patch: Partial<WakeConfig>) => {
    saveSettings({ wake: patch }).catch(e => flash(e.message));
  };

  const scene = reply && sceneIdx >= 0 && sceneIdx < reply.sahneler.length ? reply.sahneler[sceneIdx] : null;
  const photo = scene?.gorsel.foto ?? null;
  const done = !!reply && sceneIdx >= reply.sahneler.length;
  const caption = core === 'listening' ? interim || 'dinliyorum…' : scene?.ses ?? preCaption;
  const showCta = core === 'idle' && !caption;

  // Görselsiz yorum sahnesinde bir önceki görsel ekranda kalır; çekirdek her sahnede büyüyüp küçülmez.
  const visualIdx = useMemo(() => {
    if (!reply || sceneIdx < 0 || sceneIdx >= reply.sahneler.length) return -1;
    for (let i = sceneIdx; i >= 0; i--) if (reply.sahneler[i].gorsel.tip !== 'yok' && reply.sahneler[i].gorsel.tip !== 'video') return i;
    return -1;
  }, [reply, sceneIdx]);
  const visualScene = visualIdx >= 0 ? reply!.sahneler[visualIdx] : null;
  const agenda = useMemo(() => (reply ? buildAgenda(reply) : []), [reply]);
  const speakingReply = core === 'speaking' && !!reply && sceneIdx >= 0 && !done;
  const showAgenda = speakingReply && agenda.length > 0;

  // Bağlamsal vurgu: anlatılan sahne doları/euroyu/havayı anıyorsa ilgili panel 1,5 sn parlar.
  useEffect(() => {
    if (core !== 'speaking' || !scene) return;
    const targets = highlightsFor(scene.ses);
    if (!targets.length) return;
    setHl(targets);
    const t = setTimeout(() => setHl(NO_HIGHLIGHT), 1500);
    return () => { clearTimeout(t); setHl(NO_HIGHLIGHT); };
  }, [scene, core]);

  const dashLoading = !dash && !dashTried;
  // Uyurken ve açılış sekansının ilk 2,2 sn'sinde arayüz gizli (yer kaplamaya devam eder: çekirdek kıpırdamaz)
  const uiHidden = wstate === 'sleep' || wstate === 'attention' || (wstate === 'waking' && phase !== 'panels');
  const showSleep = wstate === 'sleep' || wstate === 'attention' || (wstate === 'waking' && phase === 'spark');
  const demo = !!dash?.demo;

  return (
    <div className={`app dev-${device} state-${core} w-${wstate}${uiHidden ? ' hide-ui' : ''}${entering ? ' ui-enter' : ''}${glow ? ' wake-glow' : ''}`}>
      {/* El Kontrolü tam ekranken arkadaki arayüz hiç çizilmez: Mark 2'nin küresi ve halkaları görünmese de her karede
          çiziliyordu; bir MacBook'ta El Kontrolü 48 FPS'te kalıyordu (gizleyince 64). Kapanınca geri gelir. */}
      {hands ? null : ui === 'mark2' ? (
        <Suspense fallback={null}>
          <Mark2
            device={device}
            online={online}
            connected={connected}
            mock={mock}
            model={model}
            dash={dash}
            core={core}
            level={coreLevel}
            introAt={(wstate === 'awake' || wstate === 'waking') ? introAt : null}
            reply={reply}
            sceneIdx={sceneIdx}
            visualScene={visualScene}
            visualKey={reply ? reply.id + visualIdx : ''}
            photo={speakingReply ? photo : null}
            photoSrc={photoSrc}
            speakingReply={speakingReply}
            agenda={agenda}
            caption={caption}
            telemetry={telemetry}
            hl={hl}
            checks={checks && <WakeChecks health={checks.health} failed={checks.failed} />}
            panelKey={panelKey}
            input={input}
            setInput={setInput}
            onSubmit={t => submit(t)}
            onMic={toggleMic}
            onCamera={() => { voice.unlock(); fileRef.current?.click(); }}
            onLiveCamera={openLiveCamera}
            home={home}
            onHome={() => setHomeOpen(o => !o)}
            onHands={toggleHands}
            onStop={stopPlayback}
            onDrawer={d => setDrawer(drawer === d ? null : d)}
            onSleep={() => { voice.unlock(); postSleep(); }}
          />
        </Suspense>
      ) : (
        <>
        {/* Arka plan: sahne fotoğrafı (yavaş yakınlaşma) */}
        <div className="backdrop">
          <AnimatePresence>
            {photo && (
              <motion.div key={photo.url} className="photo" initial={{ opacity: 0, scale: 1.12 }} animate={{ opacity: 1, scale: 1.0 }} exit={{ opacity: 0 }} transition={{ opacity: { duration: 0.9 }, scale: { duration: 9, ease: 'linear' } }}>
                <img src={photoSrc(photo.url)} alt="" onError={e => ((e.target as HTMLImageElement).style.display = 'none')} />
              </motion.div>
            )}
          </AnimatePresence>
          <div className="grid-bg" />
          <div className="vignette" />
          <div className="scanlines" />
        </div>

        <TopBar me={device} online={online} model={model} connected={connected} mock={mock} />
        <CompactStrip data={dash} portfoy={portfoy} okunmamis={okunmamis} mesai={mesai} onOpen={setSheet} />
        <LiveSheet open={sheet} onClose={() => setSheet('')} portfoy={portfoy} mesajlar={shownMsgs} okunmamis={okunmamis} mesai={mesai} onAddMesai={addMesai} onAddHolding={addHolding} onFilterMsgs={() => setMsgFilterOpen(true)} onOpenMsg={openMsg} />
        {chatId && <MessageChat id={chatId} onClose={() => setChatId(null)} onChanged={() => loadMsgsRef.current()} />}
        {msgFilterOpen && <MessageFilter filtre={ekran.mesajlar} onClose={() => setMsgFilterOpen(false)} onSave={kisiler => { const m = { goster: true, whatsapp: true, telegram: true, arama: true, grup: true, sadeceOkunmamis: false, ...ekran.mesajlar, kisiler }; ekranCommit({ mesajlar: m }); flash(kisiler.length ? `Ekranda ${kisiler.length} kişi/grubun mesajları görünecek` : 'Ekranda herkesin mesajları görünecek'); }} />}

        <main className="stage">
          <DashResizers ekran={ekran} setLocal={ekranLocal} commit={ekranCommit} />
          {/* Sol sütun: hava + sistem */}
          <aside className="dash-col left" key={'l' + panelKey}>
            <WeatherPanel index={0} data={dash?.weather ?? null} loading={dashLoading} demo={demo} highlight={hl.includes('weather')} />
            <SystemPanel index={1} sys={dash?.system ?? null} news={dash?.news ?? null} online={online} demo={demo} loading={dashLoading} />
          </aside>

          {/* Orta: çekirdek; konuşurken yanında büyük sahne görseli */}
          {/* Görselli düzen: cevapta en az bir görsel varsa (akış listesinden bağımsız; yeni görsel tipleri de sayılır) */}
          <div className={'focus' + (speakingReply && reply!.sahneler.some(s => s.gorsel.tip !== 'yok' && s.gorsel.tip !== 'video') ? ' has-visual' : '')}>
            <div className="core-wrap" {...pinch}>
              {/* Uyurken çekirdek çizilmez (pil); uyanışta halkalar sırayla çizilerek gelir */}
              {(wstate === 'awake' || wstate === 'waking') && <Core state={core} level={coreLevel} introAt={introAt} />}
              <div className="core-label">{wstate === 'waking' ? 'başlatılıyor' : core === 'idle' ? 'hazır' : core === 'listening' ? 'dinliyor' : core === 'thinking' ? 'düşünüyor' : 'konuşuyor'}</div>
              <Telemetry lines={core === 'thinking' || core === 'speaking' ? telemetry : []} />
              {checks && <WakeChecks health={checks.health} failed={checks.failed} />}
            </div>
            <div className="visual-wrap">
              <AnimatePresence mode="wait">
                {speakingReply && visualScene && (
                  <motion.div key={reply!.id + visualIdx} className="visual-slot">
                    <Visual g={visualScene.gorsel} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            {photo && <div className="photo-credit">{photo.kind === 'temsili' ? 'temsili görsel · yapay zeka' : `foto · ${photo.credit}`}</div>}
          </div>

          <div className="caption">
            <AnimatePresence mode="wait">
              {caption && (
                <motion.p key={core === 'listening' ? 'dinliyor' : caption} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
                  {caption}
                </motion.p>
              )}
            </AnimatePresence>
            {reply && sceneIdx >= 0 && !done && (
              <div className="scene-dots">{reply.sahneler.map((_, i) => <span key={i} className={i === sceneIdx ? 'on' : i < sceneIdx ? 'past' : ''} />)}</div>
            )}
            {/* Bekleme düğmeleri sahne görselleriyle aynı mode="wait" grubunda değil: görselin çıkışını beklemezler. */}
            <AnimatePresence>
              {showCta && (
                <motion.div key="cta" className="cta" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.15 } }} transition={{ duration: 0.35 }}>
                  {!reply && <div className="cta-hint">{speechRecognitionSupported() ? 'Mikrofona dokun ya da yaz.' : 'Bir şey yaz.'}</div>}
                  <div className="chips">
                    {done && reply?.detay && <button className="detail-cta" onClick={() => setDrawer('detay')}>detaylı özeti aç ↗</button>}
                    {SUGGESTIONS.map(s => <button key={s} onClick={() => submit(s)}>{s}</button>)}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Sağ sütun: piyasalar + gündem; konuşurken gündem "Bugünün akışı"na dönüşür */}
          <aside className="dash-col right" key={'r' + panelKey}>
            <MarketsPanel index={2} data={dash?.markets ?? null} loading={dashLoading} demo={demo} highlight={hl} portfoy={portfoy} mesai={mesai} onAddMesai={addMesai} onAddHolding={addHolding} />
            <AnimatePresence mode="wait" initial={false}>
              {showAgenda ? (
                <AgendaPanel key={'agenda-' + reply!.id} reply={reply!} items={agenda} sceneIdx={sceneIdx} />
              ) : (
                <NewsStatsPanel key="news" index={3} data={dash?.news ?? null} loading={dashLoading} demo={demo} mesajlar={ekran.mesajlar?.goster === false ? null : shownMsgs} okunmamis={okunmamis} onFilterMsgs={() => setMsgFilterOpen(true)} onOpenMsg={openMsg} />
              )}
            </AnimatePresence>
          </aside>
        </main>

        <HeadlineTicker headlines={dash?.news.headlines ?? null} loading={dashLoading} demo={demo} />

        <footer className="dock">
          <button className="icon-btn" onClick={() => setDrawer(drawer ? null : 'gecmis')} aria-label="Menü">☰</button>
          <form className="ask" onSubmit={e => { e.preventDefault(); submit(input); }}>
            <input value={input} onChange={e => setInput(e.target.value)} placeholder="Jarvis'e sor…" enterKeyHint="send" />
          </form>
          <button className="icon-btn cam" onClick={() => setHomeOpen(o => !o)} aria-label="Akıllı ev" title="Akıllı ev">
            <svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7M5 10v10h14V10" /><path d="M10 20v-5h4v5" /></svg>
          </button>
          <button className="icon-btn cam" onClick={toggleHands} aria-label="El kontrolü" title="El kontrolü (H)">
            <svg viewBox="0 0 24 24"><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V13M8 11.5a1.5 1.5 0 0 0-3 0V14a7 7 0 0 0 7 7h1a6 6 0 0 0 6-6V9.5a1.5 1.5 0 0 0-3 0" /></svg>
          </button>
          <button className="icon-btn cam live" onClick={openLiveCamera} aria-label="Canlı kamera" title="Canlı kamera">
            <svg viewBox="0 0 24 24"><rect x="3" y="7" width="13" height="10" rx="2" /><path d="M16 11l5-3v8l-5-3z" /></svg>
          </button>
          <button className="icon-btn cam" onClick={() => { voice.unlock(); fileRef.current?.click(); }} aria-label="Fotoğraf ya da dosya gönder" title="Fotoğraf ya da dosya gönder (PDF, Word, video, ses…)">
            <svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          </button>
          <button className={'mic ' + (core === 'listening' ? 'live' : '')} onPointerDown={() => { if (core !== 'listening' && recorderSupported()) warmMic(); }} onClick={toggleMic} aria-label="Konuş">
            <svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
          {core === 'speaking' && <button className="icon-btn" onClick={stopPlayback} aria-label="Durdur">■</button>}
        </footer>
        </>
      )}

      <ApprovalCards version={approvalKey} />
      {links.length > 0 && (
        <div className="link-cards">
          {links.map(l => (
            <div key={l.id} className="link-card">
              <div className="lc-head"><b>{l.baslik}</b><button aria-label="Kapat" onClick={() => setLinks(x => x.filter(y => y.id !== l.id))}>✕</button></div>
              {l.aciklama && <p>{l.aciklama}</p>}
              {l.url && <a className="lc-btn" href={l.url} target={l.url.startsWith('tel:') ? undefined : '_blank'} rel="noopener noreferrer" onClick={() => setTimeout(() => setLinks(x => x.filter(y => y.id !== l.id)), 500)}>{l.dugme || 'Aç'}</a>}
            </div>
          ))}
        </div>
      )}
      <AnimatePresence>
        {drawer && (
          <motion.aside className="drawer" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 28, stiffness: 260 }}>
            <div className="drawer-tabs">
              {(['detay', 'gecmis', 'ayarlar'] as const).map(t => (
                <button key={t} className={drawer === t ? 'on' : ''} onClick={() => setDrawer(t)}>{t === 'detay' ? 'Detay' : t === 'gecmis' ? 'Geçmiş' : 'Ayarlar'}</button>
              ))}
              <button className="close" onClick={() => setDrawer(null)}>✕</button>
            </div>
            <div className="drawer-body">
              {drawer === 'detay' && (reply?.detay ? <Markdown text={reply.detay} /> : <p className="muted">Henüz detay yok.</p>)}
              {drawer === 'gecmis' && (
                <ul className="history">
                  {messages.length === 0 && <p className="muted">Konuşma boş.</p>}
                  {messages.map((m, i) => (
                    <li key={i} className={m.role}>
                      <span className="who">{m.role === 'user' ? `sen · ${DEVICE_LABEL[m.device]}` : 'jarvis'}</span>
                      <span className="txt">{m.text}</span>
                      {m.reply && <button className="replay" onClick={() => { voice.unlock(); setDrawer(null); play(m.reply!); }}>▶ burada oynat</button>}
                    </li>
                  ))}
                </ul>
              )}
              {drawer === 'ayarlar' && (
                <div className="settings">
                  <label>Ekran (tüm cihazlarda)</label>
                  <div className="seg">
                    <button className={ui === 'mark1' ? 'on' : ''} onClick={() => saveSettings({ ui: 'mark1' }).catch(e => flash(e.message))}>Mark 1 · sade</button>
                    <button className={ui === 'mark2' ? 'on' : ''} onClick={() => saveSettings({ ui: 'mark2' }).catch(e => flash(e.message))}>Mark 2 · yoğun HUD</button>
                  </div>
                  <p className="muted small">Mark 2 geniş ekran için tasarlandı; telefonda sade bir düzene geçer.</p>
                  <label>Tema</label>
                  <div className="seg theme-seg">
                    {themes.map(t => (
                      <button key={t.id} className={theme === t.id ? 'on' : ''} data-swatch={t.id} onClick={() => saveSettings({ theme: t.id }).catch(e => flash(e.message))}>
                        <i className="swatch" />{t.ad}
                      </button>
                    ))}
                  </div>
                  <ScreenLayout ekran={ekran} onChange={patch => { setEkran(x => ({ ...x, ...patch })); saveSettings({ ekran: patch }).catch(e => flash(e.message)); }} />
                  <label>Cevap hızı</label>
                  <div className="seg">
                    <button className={hiz === 'hizli' ? 'on' : ''} onClick={() => saveSettings({ hiz: 'hizli' }).then(() => flash('Hızlı mod: kısa sürede cevap')).catch(e => flash(e.message))}>⚡ Hızlı</button>
                    <button className={hiz === 'dengeli' ? 'on' : ''} onClick={() => saveSettings({ hiz: 'dengeli' }).then(() => flash('Dengeli mod: zor sorularda daha uzun düşünebilir')).catch(e => flash(e.message))}>🧠 Dengeli</button>
                  </div>
                  <p className="muted small">Hızlı: her soruda hızlı model{hizliModel ? ` (${hizliModel})` : ''}, cevap birkaç saniyede başlar. Dengeli: soru zorsa daha güçlü ve yavaş bir model seçilir.</p>
                  <label>Konuşma tonu (tüm cihazlarda)</label>
                  <div className="seg">
                    {personas.map(p => (
                      <button key={p.id} className={persona === p.id ? 'on' : ''} onClick={() => {
                        if (p.onay && persona !== p.id && !confirm('Bu ton argo ve küfür içerir (+18). Jarvis sizinle bu şekilde konuşsun mu?')) return;
                        saveSettings({ persona: p.id }).then(() => flash(`Ton: ${p.ad} · bir sonraki cevaptan itibaren`)).catch(e => flash(e.message));
                      }}>{p.ad}</button>
                    ))}
                  </div>
                  <p className="muted small">Ton hem konuşma üslubunu hem de seslendirmeyi değiştirir. Doğruluk ve onay kuralları her tonda aynıdır.</p>
                  <DailySettings flash={flash} />
                  <ExpenseSettings flash={flash} />
                  <TgChannelSettings flash={flash} />
                  <IndicatorSettings flash={flash} />
                  <label>Söze girme (Jarvis konuşurken sesle kesme)</label>
                  <p className="muted small">Jarvis konuşurken siz de konuşursanız cevabı susturur ve sizi dinler. Hoparlörden çıkan kendi sesi bunu tetiklemez. Sohbet modu açıkken onun kendi söze girmesi kullanılır.</p>
                  <div className="seg">
                    <button className={kesmeOn ? 'on' : ''} onClick={() => setKesmeOn(v => { saveConvPref('kesme', !v); return !v; })}>{kesmeOn ? '✅' : '⬜'} Konuşurken sesle kesebileyim</button>
                  </div>
                  {kesmeOn && (
                    <div className="seg">
                      {(['dusuk', 'orta', 'yuksek'] as const).map(h => (
                        <button key={h} className={kesmeHas === h ? 'on' : ''} onClick={() => { setKesmeHas(h); try { localStorage.setItem('jarvis.kesme.hassas', h); } catch { /* yok say */ } }}>
                          {h === 'dusuk' ? 'Düşük' : h === 'orta' ? 'Orta' : 'Yüksek'}
                        </button>
                      ))}
                    </div>
                  )}
                  {kesmeOn && <p className="muted small">{HASSASIYET_ETIKET[kesmeHas]}. Ortam gürültülüyse düşük, sesiniz çok kısıksa yüksek seçin.</p>}
                  <label>Sohbet modu (ChatGPT gibi sesli sohbet)</label>
                  {!convSupported ? <p className="muted small">Bu tarayıcıda sürekli dinleme yok. Bilgisayarda Chrome ya da Edge ile açın (iPhone Safari desteklemiyor).</p> : (
                    <>
                      <p className="muted small">Açıkken Jarvis sürekli dinler: "Merhaba Jarvis", "Selam Jarvis", "Hey Jarvis" ya da "Jarvis, …" deyince uyanır; cevaptan sonra mikrofona basmadan konuşmaya devam edersiniz. Jarvis konuşurken söze girerseniz durur, sorunuzu cevaplar ve "kaldığım yerden devam edeyim mi?" diye sorar ("devam et" deyince sürdürür). 30 saniye konuşulmazsa ya da "görüşürüz / teşekkürler bu kadar" deyince yeniden "Merhaba Jarvis" bekler. Hoparlörle söze girme bazen Jarvis'in kendi sesine takılabilir; kulaklık en iyisidir.</p>
                      <div className="seg">
                        <button className={convOn ? 'on' : ''} onClick={() => { voice.unlock(); setConvOn(v => { saveConvPref('acik2', !v); return !v; }); }}>{convOn ? '✅ Sohbet modu açık' : 'Sohbet modu kapalı'}</button>
                        <button className={convBarge ? 'on' : ''} onClick={() => setConvBarge(v => { saveConvPref('soze', !v); return !v; })}>{convBarge ? '✅' : '⬜'} Konuşurken söze girebileyim</button>
                        <button className={convBare ? 'on' : ''} onClick={() => setConvBare(v => { saveConvPref('selam', !v); return !v; })}>{convBare ? '✅' : '⬜'} Yalnız "Selam / Merhaba" da uyandırsın</button>
                      </div>
                      {convOn && <ConvDiagnostics conv={convRef} lastTurn={lastTurnRef} flash={flash} />}
                      {convOn && <p className="small">Durum: <b>{convState === 'uyandirma' ? '"Merhaba Jarvis" bekleniyor' : convState === 'dinliyor' ? 'sohbetteyiz, dinliyorum' : convState === 'konusuyor' ? 'Jarvis konuşuyor' : convState === 'dusunuyor' ? 'düşünüyor' : convState === 'hata' ? 'mikrofon izni yok' : 'kapalı'}</b></p>}
                    </>
                  )}
                  <MicTest flash={flash} />
                  <SpeakerSettings flash={flash} />
                  <OfflineVoice flash={flash} />
                  <XttsSettings flash={flash} />
                  <KeySettings flash={flash} />
                  <ProviderSettings flash={flash} />
                  <ExchangeSettings flash={flash} />
                  <PortfolioSettings flash={flash} />
                  <MesaiSettings flash={flash} />
                  <ContactsSettings flash={flash} />
                  <MessagingSettings flash={flash} />
                  <AndroidSettings flash={flash} />
                  <ExtensionSettings flash={flash} />
                  <TakipSettings flash={flash} />
                  <ErrorLog flash={flash} />
                  <ProfileSettings flash={flash} />
                  <DefterSettings />
                  <LibrarySettings flash={flash} version={libKey} />
                  <label>Bu cihazın rolü</label>
                  <div className="seg">
                    <button className={getRole() === 'ekran' ? 'on' : ''} onClick={() => setRole('ekran')}>Ekran</button>
                    <button className={getRole() === 'kamera' ? 'on' : ''} disabled={!cameraEnabled} onClick={() => setRole('kamera')}>Kamera (Jarvis'in gözü)</button>
                  </div>
                  <p className="muted small">
                    {cameraEnabled
                      ? 'Kamera rolünde bu cihaz Jarvis arayüzü yerine kamera ekranını açar; görüntüsü diğer ekranlarda canlı izlenir ve Jarvis istenince ona bakar.'
                      : 'Kamera özelliği kapalı: sunucuda ACCESS_TOKEN tanımlı değil. Görüntü taşıyan bir özellik olduğu için erişim anahtarı olmadan açılmaz (README → Kamera cihazı).'}
                  </p>
                  <label>Bu cihaz</label>
                  <div className="seg">
                    {(['masaustu', 'tablet', 'telefon'] as Device[]).map(d => (
                      <button key={d} className={device === d ? 'on' : ''} onClick={() => { saveDevice(d); setDevice(d); }}>{DEVICE_LABEL[d]}</button>
                    ))}
                  </div>
                  <label>Fotoğraf modu</label>
                  <div className="seg">
                    <button className={photoMode === 'haber' ? 'on' : ''} onClick={() => setPhotoMode('haber')}>Haber fotoğrafı</button>
                    <button className={photoMode === 'video' ? 'on' : ''} onClick={() => setPhotoMode('video')}>Video (stok)</button>
                  </div>
                  <p className="muted small">Video modu, çekimde telifsiz stok fotoğraf kullanır.</p>
                  <label>Seslendiren</label>
                  {voiceSel && (
                    <div className="seg">
                      {(['onyx', 'echo', 'fable'] as const).map(v => (
                        <button key={v} className={voiceSel.voice === v ? 'on' : ''} onClick={() => chooseVoice({ model: /^(xtts|voicestudio|azure|eleven|browser)/i.test(voiceSel.model) ? (voices?.find(x => x.voice === v)?.model ?? 'gpt-4o-mini-tts') : voiceSel.model, voice: v, speed: voiceSel.speed }, `Jarvis · ${v[0].toUpperCase()}${v.slice(1)}`)}>
                          🎙️ {v[0].toUpperCase()}{v.slice(1)}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="muted small">Jarvis'in kendi 3 sesi. Sesle de değiştirebilirsiniz: "sesini echo yap", "daha hızlı oku".</p>
                  <label>Mikrofon güçlendirme</label>
                  <div className="seg">
                    <button className={micBoost ? 'on' : ''} onClick={() => { const v = !micBoost; setMicBoostState(v); setMicBoost(v); flash(v ? '🎙️ Kısık mikrofon sesi otomatik güçlendirilecek' : 'Mikrofon güçlendirme kapalı'); }}>{micBoost ? '✅' : '⬜'} 🎙️ Kısık mikrofonu otomatik güçlendir</button>
                  </div>
                  <p className="muted small">Mikrofon sesi düşükse Jarvis kaydı yazılımla 15 kata kadar yükseltir (sınırlayıcıyla, cızırtısız). Sesiniz bozuk geliyorsa kapatın.</p>
                  <label>Hızlı canlı sohbet (Gemini Live)</label>
                  <div className="seg">
                    <button className={canliMod ? 'on' : ''} onClick={() => { const v = !canliMod; setCanliMod(v); liveFailedRef.current = false; try { localStorage.setItem('jarvis.canli', v ? '1' : '0'); } catch { /* */ } flash(v ? '⚡ Mikrofon artık canlı sohbet açar' : 'Mikrofon normal kayda döndü'); }}>{canliMod ? '✅' : '⬜'} ⚡ Mikrofona basınca canlı sohbet</button>
                  </div>
                  <p className="muted small">Konuştuğunuz an cevap verir, sözünü kesebilirsiniz; haber, mesaj, tarayıcı gibi işleri Jarvis'in asıl beynine yaptırır. Ses Gemini'nin canlı sesidir (onyx'e en yakın: Charon). Gemini anahtarı gerekir; açılamazsa normal mikrofon kullanılır.</p>
                  {voices && voiceSel && voices.some(v => v.gender) && (
                    <div className="seg">
                      {(['erkek', 'kadin'] as const).map(g => {
                        const cur = voices.find(v => v.model === voiceSel.model && v.voice === voiceSel.voice)?.gender;
                        const pick = voices.find(v => v.gender === g);
                        return (
                          <button key={g} className={cur === g ? 'on' : ''} disabled={!pick} onClick={() => pick && chooseVoice({ model: pick.model, voice: pick.voice, speed: voiceSel.speed }, pick.label)}>
                            {g === 'erkek' ? 'Erkek ses' : 'Kadın ses'}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {voices === null ? <p className="muted small">yükleniyor…</p> : voices.length === 0 ? (
                    <p className="muted small">Doğrulanmış ses yok. Sunucuda <code>npm run voices</code> çalıştırın.</p>
                  ) : (
                    [...new Set(voices.map(voiceGroup))].map(group => (
                      <div key={group} className="vgroup">
                        <div className="vgroup-title">{group}</div>
                        {voices.filter(v => voiceGroup(v) === group).map(v => {
                          const on = voiceSel?.model === v.model && voiceSel?.voice === v.voice;
                          return (
                            <div key={v.id} className={'vrow' + (on ? ' on' : '')}>
                              <button className="vpick" onClick={() => voiceSel && chooseVoice({ model: v.model, voice: v.voice, speed: voiceSel.speed }, v.label)}>
                                <span className="vmark">{on ? '●' : '○'}</span>
                                <span className="vname">{v.label.split(' · ')[0]}</span>
                                <span className="vmeta">{voiceTone(v.f0)}{v.wpm ? ` · ${v.wpm} kel/dk` : ''}</span>
                              </button>
                              <button className="vplay" onClick={() => previewVoice(v.id)}>▶ dinle</button>
                            </div>
                          );
                        })}
                      </div>
                    ))
                  )}
                  {elevenUse && (
                    <p className="muted small">
                      ElevenLabs kullanımı: {elevenUse.used.toLocaleString('tr-TR')} / {elevenUse.limit.toLocaleString('tr-TR')} karakter
                      {elevenUse.resetAt ? ` · ${new Date(elevenUse.resetAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} yenilenir` : ''}
                      {elevenUse.tier ? ` · ${elevenUse.tier}` : ''}
                    </p>
                  )}
                  <label>Konuşma hızı · {(speedDraft ?? voiceSel?.speed ?? 1.08).toLocaleString('tr-TR')}×</label>
                  <input className="range" type="range" min={0.9} max={1.3} step={0.02} value={speedDraft ?? voiceSel?.speed ?? 1.08} onChange={e => setSpeedDraft(Number(e.target.value))} />
                  <label>Jarvis efekti (sahne geçiş sesi)</label>
                  <div className="seg">
                    <button className={sfxOn ? 'on' : ''} onClick={() => saveSettings({ sfx: true })}>Açık</button>
                    <button className={!sfxOn ? 'on' : ''} onClick={() => saveSettings({ sfx: false })}>Kapalı</button>
                  </div>
                  <label>Tarayıcı sesi (çevrimdışı yedek)</label>
                  {bVoices.length === 0 ? <p className="muted small">Bu cihazda Türkçe tarayıcı sesi yok.</p> : (
                    <div className="vgroup">
                      {bVoices.map(b => {
                        const on = voiceSel?.model === 'browser' && voice.browserVoiceName === b.name;
                        return (
                          <div key={b.name} className={'vrow' + (on ? ' on' : '')}>
                            <button className="vpick" onClick={() => { voice.browserVoiceName = b.name; if (voiceSel) chooseVoice({ model: 'browser', voice: b.name, speed: voiceSel.speed }, `${b.name} (tarayıcı)`); }}>
                              <span className="vmark">{on ? '●' : '○'}</span>
                              <span className="vname">{b.name}</span>
                              <span className="vmeta">{b.localService ? 'cihazda' : 'çevrimiçi'}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <p className="muted small">Tarayıcı sesleri her cihazda farklıdır; seçim tüm cihazları tarayıcı sesine geçirir, ses adı bu cihazda saklanır.</p>
                  {wake && (
                    <WakeSettings
                      cfg={wake}
                      device={device}
                      calibrating={calibrating}
                      onCalibrate={on => { voice.unlock(); setAudioReady(true); setCalibrating(on); }}
                      onSave={saveWake}
                      onSleep={() => { voice.unlock(); postSleep(); }}
                      onTestWake={() => postWake('test (ayarlar)')}
                      onLiveSens={v => { const d = clapRef.current?.detector; if (d) d.sens = v; }}
                    />
                  )}
                  {micError && calibrating && <p className="muted small">{micError}</p>}
                  <button className="danger" onClick={() => clearConversation()}>Konuşmayı temizle</button>
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {cameraEnabled && <CameraPanel />}

      <AnimatePresence>{homeOpen && home && <HomePanel home={home} onClose={() => setHomeOpen(false)} />}</AnimatePresence>
      <AnimatePresence>{homeToast && !homeOpen && <HomeToast key={homeToast} text={homeToast} />}</AnimatePresence>

      {hands && (
        <Suspense fallback={null}>
          <HandControl demo={hands === 'demo'} caption={caption} core={core} onAction={onHandAction} onClose={() => setHands(null)} userName={userName} onFaceLock={onFaceLock}
            kitaplik={KITAPLIK_DEMO} libraryKey={libKey} scanSignal={scanSig} onScanDone={onScanDone}
            onBookRead={readBook} onBookOpen={k => { openBook.current = k; }} planetCmd={planetCmd} onMimic={onMimic} />
        </Suspense>
      )}

      <AnimatePresence>{video && <VideoPanel key={video.id} video={video} onClose={closeVideo} />}</AnimatePresence>

      <input ref={fileRef} type="file" multiple hidden onChange={e => { onFiles(e.target.files); e.target.value = ''; }} />
      <Handoff info={handoff} />

      {showSleep && (
        <SleepLayer
          mode={wstate === 'waking' ? 'waking' : wstate === 'attention' ? 'attention' : 'sleep'}
          heard={heardLive}
          hint={micError}
          onDoubleTap={() => postWake('çift dokunma')}
        />
      )}

      {bildirim && createPortal(
        <div className={`msg-notify msg-${bildirim.platform}`} role="button" tabIndex={0} title="Sohbeti aç"
          onClick={() => bildirim.id ? openMsg({ id: bildirim.id }) : setBildirim(null)} onKeyDown={ev => { if (ev.key === 'Enter' && bildirim.id) openMsg({ id: bildirim.id }); }}>
          <span className="msg-notify-ic">{bildirim.platform === 'whatsapp' ? '🟢' : bildirim.platform === 'telegram' ? '🔵' : '📞'}</span>
          <span className="msg-notify-body"><b>{bildirim.grup ? '👥 ' : ''}{bildirim.ad}</b><span>{bildirim.metin}</span><i>Açmak için tıklayın</i></span>
          <button className="msg-notify-x" aria-label="Kapat" onClick={ev => { ev.stopPropagation(); setBildirim(null); }}>✕</button>
        </div>, document.body
      )}
      <AnimatePresence>
        {toast && <motion.div className="toast" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{toast}</motion.div>}
        {error && <motion.div className="toast err">{error}</motion.div>}
        {soundHint && <motion.div key="sound" className="toast sound-hint" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>Sesi açmak için ekrana dokunun</motion.div>}
      </AnimatePresence>
    </div>
  );
}
