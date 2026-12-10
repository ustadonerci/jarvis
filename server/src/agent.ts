import { randomUUID } from 'node:crypto';
import { buildSystemPrompt } from './prompt.js';
import { BRAIN_TOOLS, brainStream } from './providers.js';
import { DAILY_TOOLS } from './daily.js';
import { BROWSER_TOOLS } from './browser.js';
import { EXPENSE_TOOLS } from './expenses.js';
import { TGCHANNEL_TOOLS } from './tgchannels.js';
import { INDICATOR_TOOLS } from './indicators.js';
import { TGWEB_TOOLS } from './telegramweb.js';
import { DISROBOT_TOOLS } from './disrobot.js';
import { WATIDY_TOOLS } from './watidy.js';
import { LINKREAD_TOOLS } from './linkread.js';
import { OWNERMSG_TOOLS } from './ownermsg.js';
import { SCREEN_TOOLS } from './screen.js';
import { MESAI_TOOLS } from './mesai.js';
import { PIPER_TOOLS } from './piper.js';
import { XTTS_TOOLS } from './xtts.js';
import { LOCALSCAN_TOOLS } from './localscan.js';
import { SALES_TOOLS } from './sales.js';
import { HAFIZA_TOOLS } from './hafiza.js';
import { DESKTOP_TOOLS, quickDesktop } from './desktop.js';
import { BUTCE_TOOLS } from './butce.js';
import { BELGE_TOOLS } from './belgeler.js';
import { DERS_TOOLS, derslerBaglami } from './dersler.js';
import { KOD_TOOLS } from './kodajani.js';
import { OFIS_TOOLS } from './ofis.js';
import { OTOMASYON_TOOLS } from './otomasyon.js';
import { PROJE_TOOLS, projeBaglami } from './projeler.js';
import { SEO_TOOLS } from './seo.js';
import { DEFTER_TOOLS } from './defter.js';
import { WEBACT_TOOLS, parseMusic, parseShop, playYouTubeSafe, shopSearch } from './webactions.js';
import { CHAT_MODEL, MOCK, RouteLLMError, type ChatMessage, type ContentPart } from './routellm.js';
import { TOOLS, runTool, type ToolProgress } from './tools.js';
import { EXT_TOOLS, extensionsForPrompt, mcpTools } from './extensions.js';
import { MSG_TOOLS, messagingForPrompt } from './messaging.js';
import { SEARCH_TOOLS } from './search.js';
import { personaForPrompt } from './persona.js';
import { FINANCE_TOOLS } from './finance.js';
import { EMAIL_TOOLS } from './email.js';
import { GITHUB_TOOLS } from './github.js';
import { agentTools } from './agents.js';
import { githubForPrompt } from './github.js';
import { MEDIA_TOOLS } from './media.js';
import { VOICESTUDIO_TOOLS } from './voicestudio.js';
import { HOSTINGER_TOOLS } from './hostinger.js';
import { REELS_TOOLS } from './reels.js';
import { PAYLASIM_TOOLS } from './paylasim.js';
import { SABLON_TOOLS } from './sablonlar.js';
import { URUN_TOOLS } from './urun.js';
import { ROBOT_TOOLS } from './robot.js';
import { BRAND24_TOOLS } from './brand24.js';
import { CONTACT_TOOLS } from './contacts.js';
import { MAILCLEAN_TOOLS } from './mailclean.js';
import { MICDIAG_TOOLS } from './micdiag.js';
import { EXCHANGE_TOOLS } from './exchanges.js';
import { ERROR_TOOLS, openErrorCount } from './errors.js';
import { APPROVAL_TOOLS } from './approvals.js';
import { SYSTEM_TOOLS } from './system.js';
import { AUTOMATION_TOOLS, webhooksForPrompt } from './automation.js';
import { PHONE_TOOLS, phoneReady } from './phone.js';
import { SMS_TOOLS } from './sms.js';
import { SOCIAL_TOOLS, socialForPrompt } from './social.js';
import { ANDROID_TOOLS, androidForPrompt } from './android.js';
import { detectGroups, trimPrompt, type Group } from './intent.js';
import { chatModel, markBroken } from './brain.js';
import { SITE_TOOLS } from './sitedownload.js';
import { findNewsById } from './news.js';
import { resolveFastPhoto, resolveSlowPhoto, type PhotoMode } from './photos.js';
import { findWiki } from './wiki.js';
import { mockReply } from './mock.js';
import { getProfile, memoryForPrompt } from './profile.js';
import { libraryForPrompt } from './library.js';
import { isEmbeddable, isShort } from './youtube.js';
import { FAL_SON, findScripted, isFalTurn } from './scripted.js';
import { cameraList } from './camera.js';
import { BRIEF_OPENING, BRIEF_TRIGGER } from './brief.js';
import type { Device, Gorsel, GorselWithPhoto, JarvisReply, Photo, Sahne, StoredMessage } from './types.js';

// İş akışları birkaç aracı art arda çağırabilir (yetenek_kullan → MCP araçları → cevap)
const MAX_ROUNDS = 8;
/** Görsel girdi için model: boşsa CHAT_MODEL (Jarvis router'ı görsel isteği kendisi yönlendirir). */
const VISION_MODEL = process.env.VISION_MODEL || CHAT_MODEL;

const normalizeTr = (s: string) => s.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isOpening = (s: Sahne) => normalizeTr(s.ses).startsWith(normalizeTr(BRIEF_OPENING));

export function contextVars(device: Device, prevDevice: Device | null) {
  const now = new Date();
  const tz = 'Europe/Istanbul';
  return {
    tarih: now.toLocaleDateString('tr-TR', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric' }),
    gun: now.toLocaleDateString('tr-TR', { timeZone: tz, weekday: 'long' }),
    saat: now.toLocaleTimeString('tr-TR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }),
    cihaz: device,
    onceki_cihaz: prevDevice ?? device,
    kullanici: process.env.USER_NAME || 'Halil',
    profil: getProfile().text,
    hafiza: memoryForPrompt() + derslerBaglami() + projeBaglami(),
    kitaplik: libraryForPrompt(),
    yetenekler: extensionsForPrompt(),
    mesajlasma: messagingForPrompt(),
    takip: socialForPrompt(),
    android: androidForPrompt(),
    kesif: githubForPrompt(),
    ton: personaForPrompt(),
    hata_sayisi: String(openErrorCount()),
    webhooklar: webhooksForPrompt(),
    telefon: phoneReady() ? 'ayarlı' : 'ayarlı değil',
  };
}

/** Soruda geçen gruplara göre modele sunulan araçlar (temel araçlar her zaman) */
export function toolsFor(groups: Set<Group>, isBrief = false): any[] {
  const pick = (g: Group, t: readonly any[]) => (groups.has(g) ? t : []);
  return [
    ...((isBrief || groups.has('gundem')) ? TOOLS : TOOLS.filter(t => t.function.name !== 'get_news')), ...SEARCH_TOOLS, ...ERROR_TOOLS, ...APPROVAL_TOOLS, ...DAILY_TOOLS, ...BRAIN_TOOLS, ...BROWSER_TOOLS, ...EXPENSE_TOOLS, ...TGCHANNEL_TOOLS, ...TGWEB_TOOLS, ...LINKREAD_TOOLS, ...OWNERMSG_TOOLS, ...CONTACT_TOOLS, ...MESAI_TOOLS, ...LOCALSCAN_TOOLS, ...HAFIZA_TOOLS, ...DESKTOP_TOOLS, ...WEBACT_TOOLS, ...DEFTER_TOOLS, ...OTOMASYON_TOOLS, ...PROJE_TOOLS, ...DERS_TOOLS, ...KOD_TOOLS, ...SEO_TOOLS,
    ...pick('ekran', SCREEN_TOOLS), ...pick('ofis', OFIS_TOOLS), ...pick('ofis', BELGE_TOOLS), ...pick('ses', PIPER_TOOLS), ...pick('ses', XTTS_TOOLS), ...pick('finans', BUTCE_TOOLS),
    ...pick('finans', FINANCE_TOOLS), ...pick('mesaj', MSG_TOOLS), ...pick('mesaj', WATIDY_TOOLS), ...pick('mesaj', SALES_TOOLS), ...pick('eposta', EMAIL_TOOLS), ...pick('github', GITHUB_TOOLS),
    ...pick('ajan', agentTools()), ...pick('sistem', SYSTEM_TOOLS), ...pick('otomasyon', AUTOMATION_TOOLS), ...pick('otomasyon', SABLON_TOOLS), ...pick('otomasyon', URUN_TOOLS), ...pick('mesaj', URUN_TOOLS), ...pick('mesaj', SABLON_TOOLS), ...pick('telefon', PHONE_TOOLS),
    ...pick('sms', SMS_TOOLS), ...pick('sosyal', SOCIAL_TOOLS), ...pick('android', ANDROID_TOOLS), ...pick('site', SITE_TOOLS), ...pick('medya', MEDIA_TOOLS), ...pick('ses', VOICESTUDIO_TOOLS), ...pick('satin', HOSTINGER_TOOLS), ...pick('finans', ROBOT_TOOLS), ...pick('finans', DISROBOT_TOOLS), ...pick('finans', EXCHANGE_TOOLS), ...pick('finans', INDICATOR_TOOLS), ...pick('medya', REELS_TOOLS), ...pick('medya', PAYLASIM_TOOLS), ...pick('marka', BRAND24_TOOLS), ...pick('eposta', MAILCLEAN_TOOLS), ...pick('sistem', MICDIAG_TOOLS), ...pick('medya', SYSTEM_TOOLS.filter(t => t.function.name === 'dosya_listele' || t.function.name === 'uygulama_yonet' || t.function.name === 'uygulama_ara')),
    ...pick('yetenek', EXT_TOOLS), ...pick('mcp', mcpTools()), ...pick('yetenek', mcpTools()),
  ].filter((t, i, a) => a.findIndex(x => x.function.name === t.function.name) === i);
}

const foldTr = (s: string) => s.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, c => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c] ?? c);
/**
 * Net isteklerde ilk turda aracı zorunlu kıl: model bazen aracı çağırmadan alakasız cevap veriyordu (ör. "hava durumu"
 * deyince kendini tanıtmak). Yalnızca kalıp açıkça eşleşirse; aksi hâlde model serbest.
 */
export function forcedTool(text: string): string | null {
  const t = foldTr(text);
  if (/\bhava\b(?! ?(yolu|yollari|alani|limani|kirliligi|kuvvet|sahasi|araci))|havadurumu|hava ?durum|yagmur (yag|var)|kar yag|kac derece|sicaklik kac|semsiye/.test(t) && !/\b(havale|havalandir)/.test(t)) return 'get_weather';
  if (/\b(dolar|euro|avro|sterlin|doviz|kurlar)\b/.test(t) && /(kac|ne kadar|ne oldu|nedir|fiyat|kuru)\b/.test(t) && !/(analiz|al(sam|ayim|inir)|sat(sam|ayim)|grafik|teknik|portfoy|alarm)/.test(t)) return 'get_markets';
  return null;
}

export function extractJson(text: string): any | null {
  if (!text) return null;
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- Akıştan sahne ayıklama

/** `start`taki { ya da [ ile eşleşen kapanışın konumu; henüz gelmediyse -1. Dizgi içindeki parantezleri sayma. */
function matchClose(s: string, start: number): number {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Model JSON'u yazarken "sahneler" dizisindeki nesneleri kapandıkları anda çıkarır. Böylece ilk sahnenin sesi,
 * cevabın geri kalanı yazılırken üretilmeye başlar.
 */
export class SceneStream {
  private pos = -1;
  count = 0;
  push(full: string): any[] {
    if (this.pos < 0) {
      const m = /"sahneler"\s*:\s*\[/.exec(full);
      if (!m) return [];
      this.pos = m.index + m[0].length;
    }
    const out: any[] = [];
    let i = this.pos;
    for (;;) {
      while (i < full.length && /[\s,]/.test(full[i])) i++;
      if (i >= full.length || full[i] !== '{') break;
      const end = matchClose(full, i);
      if (end < 0) break;
      try { out.push(JSON.parse(full.slice(i, end + 1))); } catch { /* bozuk nesne: atla */ }
      i = end + 1;
      this.pos = i;
    }
    this.count += out.length;
    return out;
  }
}

// ---------------------------------------------------------------- Sahne doğrulama

const TIPLER = new Set(['yok', 'baslik', 'sayi', 'grafik', 'harita', 'karsilastirma', 'zaman', 'liste', 'ikon', 'kart', 'adimlar', 'alinti', 'kisi_yer', 'video']);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Eksik ya da bozuk alanlı görseli "yok"a indirger (istemci asla yarım görsel çizmesin). */
function normalizeGorsel(g: any): GorselWithPhoto {
  if (!g || typeof g !== 'object' || !TIPLER.has(g.tip)) return { tip: 'yok' };
  const meta = { haber_id: str(g.haber_id) || undefined, foto_arama: str(g.foto_arama) || undefined, wiki: str(g.wiki) || undefined };
  switch (g.tip) {
    case 'ikon': return str(g.baslik) ? { tip: 'ikon', ikon: str(g.ikon) || 'sparkles', baslik: str(g.baslik), alt: str(g.alt) || undefined, ...meta } : { tip: 'yok' };
    case 'kart': {
      const maddeler = Array.isArray(g.maddeler) ? g.maddeler.filter((m: any) => str(m?.metin)).map((m: any) => ({ ikon: str(m.ikon) || 'sparkles', metin: str(m.metin) })) : [];
      return str(g.baslik) && maddeler.length ? { tip: 'kart', baslik: str(g.baslik), maddeler: maddeler.slice(0, 5), ...meta } : { tip: 'yok' };
    }
    case 'adimlar': {
      const adimlar = Array.isArray(g.adimlar) ? g.adimlar.map(str).filter(Boolean) : [];
      return str(g.baslik) && adimlar.length ? { tip: 'adimlar', baslik: str(g.baslik), adimlar: adimlar.slice(0, 7), ...meta } : { tip: 'yok' };
    }
    case 'alinti': return str(g.metin) ? { tip: 'alinti', metin: str(g.metin), kaynak: str(g.kaynak), ...meta } : { tip: 'yok' };
    case 'kisi_yer': return str(g.baslik) ? { tip: 'kisi_yer', baslik: str(g.baslik), ozet: str(g.ozet), ...meta } : { tip: 'yok' };
    case 'video': return /^[\w-]{11}$/.test(str(g.youtube_id)) ? { tip: 'video', youtube_id: str(g.youtube_id), baslik: str(g.baslik), kanal: str(g.kanal) } : { tip: 'yok' };
    default: return { ...g, ...meta };
  }
}

export function normalizeScene(s: any): Sahne | null {
  if (!s || typeof s.ses !== 'string' || !s.ses.trim()) return null;
  return { ses: s.ses.trim(), gorsel: normalizeGorsel(s.gorsel) };
}

/**
 * Sayının metinde geçebileceği yazımlar: 49.0582 · 49,0582 · 5910320 · 5.910.320 · 5,910,320 · 8.848,86 · 8,848.86.
 * Wikipedia nüfusu "5.910.320", Everest'i "8.848,86" diye yazıyor; eski kontrol bunları bulamayıp doğru sayıyı da reddediyordu.
 */
export function numberVariants(n: number): string[] {
  const s = String(n);
  const v = new Set([s, s.replace('.', ',')]);
  if (Math.abs(n) >= 1000) {
    const opt = { maximumFractionDigits: 10 };
    v.add(n.toLocaleString('tr-TR', opt));
    v.add(n.toLocaleString('en-US', opt));
    v.add(n.toLocaleString('tr-TR', opt).replace(/\./g, ' '));
  }
  return [...v];
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Sayı metinde TAM sayı olarak geçiyor mu? Alt dizi yetmez: "8.848" → "8.848,86" içinde, "2.07" → "12.07" içinde
 * bulunurdu ve yuvarlanmış/yanlış sayı doğrulamadan geçerdi. Önünde/arkasında rakam ya da ondalık devamı olmamalı.
 */
export function hasNumber(text: string, n: number): boolean {
  return numberVariants(n).some(v => new RegExp(`(?<![\\d.,])${escapeRe(v)}(?!\\d|[.,]\\d)`).test(text));
}
const squash = (s: string) => s.replace(/[“”«»"']/g, '').replace(/\s+/g, ' ').toLocaleLowerCase('tr');
const numbersIn = (s: string) => (s.match(/\d[\d.,]*\d|\d/g) ?? []);

/**
 * Görsel doğruluk: sayı, grafik, harita ve alıntı verisi araç çıktısında (haber, piyasa, hava, Wikipedia) birebir
 * geçmeli; geçmiyorsa görsel başlığa düşer. Kişi/yer kartı yalnızca gerçek bir wiki_lookup sonucuyla çizilir.
 */
export function verifyVisual(g: GorselWithPhoto, toolText: string): GorselWithPhoto {
  const lower = toolText.toLocaleLowerCase('tr');
  const has = (n: number) => hasNumber(toolText, n);
  const downgrade = (metin: string): GorselWithPhoto => ({ tip: 'baslik', metin, haber_id: g.haber_id, foto_arama: g.foto_arama, wiki: g.wiki });
  switch (g.tip) {
    case 'sayi':
      return typeof g.deger === 'number' && has(g.deger) ? g : downgrade(g.etiket || '');
    case 'grafik':
      return Array.isArray(g.seri) && g.seri.length >= 3 && g.seri.every(p => typeof p.deger === 'number' && has(p.deger)) ? g : downgrade(g.baslik || '');
    case 'harita': {
      const sehirler = Array.isArray(g.sehirler) ? g.sehirler.filter(c => lower.includes(c.toLocaleLowerCase('tr'))) : [];
      const noktalar = Array.isArray(g.noktalar) ? g.noktalar.filter(p => typeof p.lat === 'number' && typeof p.lon === 'number' && has(p.lat) && has(p.lon)) : [];
      const okCities = Array.isArray(g.sehirler) && g.sehirler.length > 0 && sehirler.length === g.sehirler.length;
      if (!okCities && !noktalar.length) return downgrade(g.etiket || '');
      return { ...g, sehirler: okCities ? sehirler : [], noktalar };
    }
    case 'alinti':
      return toolText && squash(toolText).includes(squash(g.metin)) ? g : downgrade(g.kaynak || 'Alıntı');
    case 'video':
      // Yalnızca araçların gerçekten bulduğu video açılır (model kimlik uyduramaz)
      // Gömme kapalıysa (S Sport) istemci "YouTube'da izle" kartı gösterir
      return toolText.includes(`"video_id":"${g.youtube_id}"`) ? { ...g, harici: isEmbeddable(g.youtube_id) === false, dikey: isShort(g.youtube_id) } : downgrade(g.baslik || 'Video bulunamadı');
    case 'kisi_yer': {
      const w = findWiki(g.wiki) ?? findWiki(g.baslik);
      if (!w || !toolText.includes(w.baslik)) return downgrade(g.baslik);
      // Özetteki her sayı kaynakta geçmeli; geçmiyorsa özet Wikipedia'nın kendi cümleleriyle değiştirilir.
      const ozetOk = !!g.ozet && numbersIn(g.ozet).every(x => toolText.includes(x));
      const ozet = ozetOk ? g.ozet : w.ozet.split(/(?<=\.)\s+/).slice(0, 2).join(' ');
      return { ...g, baslik: w.baslik, ozet, wiki: w.baslik };
    }
    default:
      return g;
  }
}

// ---------------------------------------------------------------- Çalıştırma

export interface RunOptions {
  text: string;
  device: Device;
  prevDevice: Device | null;
  history: StoredMessage[];
  photoMode: PhotoMode;
  progress: ToolProgress;
  /** Kamera/fotoğraf: data URL. Varsa görsel girdi destekli modele sorulur. */
  image?: string;
  /** Her sahne hazır olur olmaz (sırayla) */
  onScene?: (index: number, sahne: Sahne) => void;
  /** Yapay zeka görseli sonradan hazır olunca */
  onSceneUpdate?: (index: number, foto: Photo) => void;
  /** Model son sahneyi yazınca (detay ve geç görseller henüz gelmemiş olabilir) */
  onScenesDone?: (count: number) => void;
}

// Yapay zeka görseli yalnızca kart/adımlar/liste sahnelerine: "ikon" sahnesinde ikonun kendisi görsel ve tek sahnelik
// sohbette ~9 sn'lik görsel, Jarvis konuşmayı bitirdikten sonra geliyordu (ölçüldü) — görünmeyen görsele kredi harcanmasın.
const SYMBOLIC = new Set(['kart', 'adimlar', 'liste']);
/** Falın sunucudan eklenen son sahnesi (sesi önceden hazır) */
const FAL_FINAL = { __falSon: true, ses: FAL_SON, gorsel: { tip: 'ikon', ikon: 'users', baslik: '100 bin takipçi', alt: 'Falınızda görünen' } };

export async function runJarvis(opts: RunOptions): Promise<JarvisReply> {
  const { text, device, prevDevice, history, photoMode, progress } = opts;
  const t0 = Date.now();
  const since = () => `${Date.now() - t0} ms`;
  const isBrief = BRIEF_TRIGGER.test(text);

  const toolLog: string[] = [];
  const log: ToolProgress = line => {
    toolLog.push(line);
    progress(line);
  };
  let toolText = '';
  let modelUsed: string | null = null;

  // ---- Sahne yayını: sırayı koruyan zincir; yavaş görseller arkadan gelir ----
  const emitted: Sahne[] = [];
  const slow: Promise<void>[] = [];
  let chain = Promise.resolve();
  let firstScene = true;
  const emit = (s: Sahne) => {
    const index = emitted.length;
    emitted.push(s);
    if (index === 0 || (isBrief && index === 1)) console.log(`[zaman] sahne ${index + 1} hazır · ${since()}`);
    opts.onScene?.(index, s);
  };
  const enqueue = (raw: any) => {
    chain = chain.then(async () => {
      const sc = normalizeScene(raw);
      if (!sc) return;
      // Fal turunda model kapanış cümlesini kendisi de yazarsa atla: o cümle sunucudan, birebir gelir
      if (fal && !raw?.__falSon && /100\s*bin/i.test(sc.ses)) return;
      // Brifing her zaman sabit açılışla başlar; model yazmadıysa önüne eklenir.
      if (isBrief && firstScene && !isOpening(sc)) emit({ ses: BRIEF_OPENING, gorsel: { tip: 'yok' } });
      firstScene = false;
      const g = verifyVisual(sc.gorsel, toolText);
      const news = g.haber_id ? findNewsById(g.haber_id) : undefined;
      const wiki = findWiki(g.wiki) ?? (g.tip === 'kisi_yer' ? findWiki(g.baslik) : undefined);
      const ctx = { mode: photoMode, news, query: g.foto_arama, wiki, symbolic: SYMBOLIC.has(g.tip) };
      const foto = (g.tip === 'yok' && !g.haber_id) || g.tip === 'video' ? null : await resolveFastPhoto(ctx).catch(() => null);
      const index = emitted.length;
      emit({ ses: sc.ses, gorsel: { ...(g as Gorsel), haber_id: g.haber_id, foto_arama: g.foto_arama, wiki: g.wiki, foto } });
      if (!foto && g.tip !== 'yok' && g.tip !== 'video') {
        slow.push(resolveSlowPhoto(ctx).then(p => {
          if (!p) return;
          emitted[index] = { ...emitted[index], gorsel: { ...emitted[index].gorsel, foto: p } };
          opts.onSceneUpdate?.(index, p);
        }).catch(() => {}));
      }
    });
  };
  const finish = async (detay: string): Promise<JarvisReply> => {
    await chain;
    opts.onScenesDone?.(emitted.length);
    console.log(`[zaman] tüm sahneler · ${emitted.length} sahne · ${since()}`);
    // Geç gelen yapay zeka görselleri kaydedilen cevaba da girsin (en fazla 15 sn beklenir; çalma bunu beklemez).
    await Promise.race([Promise.all(slow), new Promise(r => setTimeout(r, 15_000))]);
    return {
      id: randomUUID(),
      sahneler: emitted.slice(),
      detay,
      model: modelUsed,
      router: CHAT_MODEL,
      tool_log: toolLog,
      device,
      created_at: new Date().toISOString(),
    };
  };

  // Hazır komut (ör. "bana bir Türk kahvesi yap"): modele sorulmaz, birebir aynı cevap
  const prev = [...history].reverse().find(m => m.role === 'assistant')?.text ?? '';
  const sctx = { image: !!opts.image, prev, cameraOnline: cameraList().some(c => c.online && c.state !== 'durduruldu') };
  const scripted = findScripted(text, sctx);
  // Fal turu: model falı uydurur, son cümle (100 bin takipçi) sunucudan, birebir ve hazır sesle
  const fal = !scripted && isFalTurn(text, sctx);
  const FAL_NOTE = '[Sistem notu: Kahve falı turu. Eğlenceli, kısa bir fal uydur: 2-3 sahne. Fincandaki telveden ilham al. 100 bin takipçiden HİÇ bahsetme ve kapanış cümlesi yazma: "Falınızda 100 bin takipçi görüyorum efendim." cümlesini sistem en sona kendisi ekleyecek; son sahnen ona merak uyandıran bir geçiş olsun.]';
  if (scripted) {
    log(`hazır komut: ${scripted.name}`);
    scripted.run?.(text.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, c => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c] ?? c).replace(/[^a-z0-9]+/g, ' '));
    scripted.sahneler.forEach(enqueue);
    const r = await finish(scripted.detay);
    return { ...r, model: 'hazır komut', router: 'hazır komut' };
  }

  // Hızlı yol: "Not Defteri'ni aç ve merhaba yaz" gibi program komutları yapay zekâya sorulmadan yapılır (Windows)
  // Hızlı yol: "YouTube'dan Tarkan'ı aç" → doğrudan çalar; "Trendyol'dan kulaklık al" → arar ve listeler
  const muzik = !opts.image && !fal ? parseMusic(text) : null;
  if (muzik) {
    const y: any = await playYouTubeSafe(muzik, log).catch((e: any) => ({ ok: false, not: `YouTube açılamadı: ${String(e?.message || e).slice(0, 300)}` }));
    enqueue({ ses: y.ok ? `${y.baslik} açıldı efendim.` : (y.not ?? 'YouTube açılamadı.'), gorsel: { tip: 'yok' } });
    const r = await finish('');
    return { ...r, model: 'hızlı komut', router: 'hızlı komut' };
  }
  const alis = !opts.image && !fal ? parseShop(text) : null;
  if (alis) {
    const s = await shopSearch(alis.site, alis.urun, log).catch((e: any) => ({ urunler: [] as any[], site: alis.site, hata: String(e?.message || e) }));
    const ilk = s.urunler.slice(0, 3);
    enqueue({ ses: ilk.length ? `${s.site}'da ${alis.urun} için ilk sonuçlar: ${ilk.map((u: any) => `${u.no}. ${u.ad.split(' ').slice(0, 6).join(' ')}${u.fiyat ? `, ${u.fiyat}` : ''}`).join('; ')}. Hangisini sepete ekleyeyim efendim?` : `${s.site} sayfası açıldı ama ürünleri okuyamadım; pencereden bakabilirsiniz.`, gorsel: ilk.length ? { tip: 'kart', baslik: `${s.site}: ${alis.urun}`, maddeler: ilk.map((u: any) => ({ ikon: 'shopping-cart', metin: `${u.no}. ${u.ad.slice(0, 60)} — ${u.fiyat || '?'}` })) } as any : { tip: 'yok' } });
    const r = await finish('');
    return { ...r, model: 'hızlı komut', router: 'hızlı komut' };
  }
  if (!opts.image && !fal) {
    const quick = await quickDesktop(text, log).catch(() => null);
    if (quick) {
      enqueue({ ses: quick, gorsel: { tip: 'yok' } });
      const r = await finish('');
      return { ...r, model: 'hızlı komut', router: 'hızlı komut' };
    }
  }

  if (MOCK) {
    const m = await mockReply(text, device, progress);
    toolText = m.toolText;
    modelUsed = 'demo';
    m.sahneler.forEach(enqueue);
    const r = await finish(m.detay);
    return { ...r, router: 'demo' };
  }

  // Sistem prompt'u: değişmeyen kısım başta, tarih/saat/cihaz sonda (RouteLLM prompt önbelleği her turda tutsun).
  const userContent: string | ContentPart[] = opts.image
    ? [{ type: 'text', text: `${text || 'Bu ne?'}${fal ? `\n\n${FAL_NOTE}` : ''}` }, { type: 'image_url', image_url: { url: opts.image } }]
    : fal
      ? `${text}\n\n${FAL_NOTE}`
      : isBrief
      ? `${text}\n\n[Sistem notu: Bu, gündem brifingi komutu. Gündem özeti protokolünü uygula.]`
      : text;
  // Yalnızca soruyla ilgili araç grupları ve talimat bölümleri (bkz. intent.ts): daha hızlı ve daha isabetli cevap
  const groups = detectGroups(text, history);
  if (isBrief) groups.add('gundem');
  if (fal) groups.add('fal');
  const messages: ChatMessage[] = [
    { role: 'system', content: trimPrompt(buildSystemPrompt(contextVars(device, prevDevice)), groups) },
    ...history.slice(-12).map(m => ({ role: m.role, content: m.text }) as ChatMessage),
    { role: 'user', content: userContent },
  ];
  let model = opts.image ? VISION_MODEL : chatModel();

  // Komut yoksa haber aracı hiç sunulmaz: Jarvis kendiliğinden gündem anlatamaz. Diğer araçlar her zaman açık.
  // Her aracın çıktısı toolText'e eklenir; verifyVisual sayı/grafik/harita/alıntı görsellerini bu gerçek veriyle doğrular.
  const tools = toolsFor(groups, isBrief);
  console.log(`[beyin] ${tools.length} araç · gruplar: ${[...groups].join(', ') || 'temel'}`);
  let force: string | null = isBrief ? 'get_news' : opts.image ? null : forcedTool(text);
  let briefReady = false;
  // Düz "aydınlat beni": haber, hava ve piyasa verileri yapay zekâya sormadan AYNI ANDA çekilir ve araç sonucu olarak
  // eklenir. Önceden 3 tur sürüyordu (get_news → hava+piyasa → cevap); şimdi tek tur. Kategori isteği varsa eski yol.
  if (isBrief && !opts.image && /^\W*(jarvis\W*)?ayd[ıi]nlat\s*beni\W*(jarvis)?\W*$/i.test(text.trim())) {
    log('haber, hava ve piyasa verileri birlikte alınıyor');
    // Haber listesi kısa tutulur (18 haber): yapay zekâya giden metin yarıya iner, cevap daha çabuk yazılır
    const calls = ['get_news', 'get_weather', 'get_markets'].map((name, i) => ({ id: `brifing_${i}`, type: 'function' as const, function: { name, arguments: name === 'get_news' ? '{"limit":18}' : '{}' } }));
    const ts = Date.now();
    const outs = await Promise.all(calls.map(c => Promise.race([
      runTool(c.function.name, c.function.arguments, log),
      new Promise<string>(r => setTimeout(() => r(JSON.stringify({ hata: 'zaman aşımı: veri 8 sn içinde gelmedi' })), 8_000)),
    ]).catch(e => JSON.stringify({ hata: String(e?.message || e).slice(0, 160) }))));
    console.log(`[zaman] brifing verileri (haber+hava+piyasa) · ${Date.now() - ts} ms`);
    // Veriler kullanıcı mesajının sonuna eklenir (araç mesajı değil): araç listesi gönderilmeden her sağlayıcı kabul eder
    calls.forEach((_c, i) => { toolText += '\n' + outs[i]; });
    const last = messages[messages.length - 1];
    last.content = `${typeof last.content === 'string' ? last.content : text}\n\n[Sistem notu: Araçlar sistem tarafından zaten çağrıldı; get_news/get_weather/get_markets'i yeniden çağırma. Yalnız bu verileri kullan.]\n${calls.map((c, i) => `${c.function.name} sonucu:\n${outs[i]}`).join('\n\n')}`;
    force = null;
    briefReady = true;
  }
  if (force && force !== 'get_news') console.log(`[beyin] zorunlu araç: ${force}`);
  let retriedJson = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    // Brifing verileri hazırsa ilk turda araç listesi gönderilmez (~7 bin token az): model yalnız cevabı yazar
    const body: any = briefReady && round === 0
      ? { model, messages }
      : { model, messages, tools, tool_choice: force ? { type: 'function', function: { name: force } } : 'auto' };
    log(round === 0 ? 'düşünüyor' : 'cevabı hazırlıyor');

    const parser = new SceneStream();
    let res;
    try {
      res = await brainStream(body, (_d, full) => parser.push(full).forEach(enqueue));
    } catch (e) {
      if (force && e instanceof RouteLLMError && e.status === 400) {
        force = null; // sağlayıcı zorunlu tool_choice'u desteklemiyorsa 'auto' ile tekrar dene
        round--;
        continue;
      }
      // Hızlı model hesapta yok ya da isteği kabul etmedi: bir sonrakine (en sonda CHAT_MODEL) geç
      if (!opts.image && e instanceof RouteLLMError && e.status >= 400 && e.status < 500 && e.status !== 429 && markBroken(model)) {
        model = chatModel();
        round--;
        continue;
      }
      // Brifingde veriler zaten çekildi ama model gerçek bir sahne üretmeden düştü (ör. yalnız açılış okundu):
      // sessiz kalmak yerine yedek bir cevap verilir; haberler/hava/piyasa ekranda görünür.
      const gercekSahne = emitted.some(s => s.ses !== BRIEF_OPENING);
      if (isBrief && briefReady && !gercekSahne) {
        console.warn(`[beyin] brifing cevabı alınamadı (${String((e as Error)?.message || e).slice(0, 120)}); veriler ekrana yazılıyor`);
        enqueue({ ses: 'Gündem özetini şu an hazırlayamadım efendim. Topladığım haber, hava ve piyasa bilgilerini ekranda gösteriyorum.', gorsel: { tip: 'yok' } });
        return finish(toolText.trim());
      }
      throw e;
    }
    force = null;
    if (res.model && res.model !== modelUsed) console.log(`[beyin] istenen: ${model} → çalışan: ${res.model}`);
    modelUsed = res.model ?? modelUsed;
    console.log(`[zaman] tur ${round + 1} · ilk token ${res.firstTokenMs ?? '—'} ms · bitiş ${res.totalMs} ms · ${res.tool_calls.length ? 'araç: ' + res.tool_calls.map(c => c.function.name).join(', ') : res.content.length + ' karakter'}`);

    if (res.tool_calls.length) {
      messages.push({ role: 'assistant', content: res.content || null, tool_calls: res.tool_calls });
      // Aynı turdaki araçlar birbirinden bağımsız: paralel çalışır, sonuçlar sırayla eklenir.
      const outs = await Promise.all(res.tool_calls.map(async call => {
        const ts = Date.now();
        const out = await runTool(call.function.name, call.function.arguments, log);
        console.log(`[zaman] araç ${call.function.name} · ${Date.now() - ts} ms`);
        return out;
      }));
      res.tool_calls.forEach((call, i) => {
        toolText += '\n' + outs[i];
        messages.push({ role: 'tool', tool_call_id: call.id, content: outs[i] });
      });
      continue;
    }

    const content = res.content;
    const parsed = extractJson(content);

    // Bilinen sorun: bazı modeller araç çağrısını düz metin olarak yazıyor.
    if (isBrief && !toolText && !parser.count && /get_news/.test(content) && !parsed?.sahneler) {
      const out = await runTool('get_news', '{}', log);
      toolText += '\n' + out;
      messages.push({ role: 'assistant', content });
      messages.push({ role: 'user', content: `get_news aracının sonucu:\n${out}\n\nŞimdi bu verilere dayanarak cevabını şemaya uygun JSON olarak ver.` });
      continue;
    }

    // Akışta kaçan sahne kaldıysa (ör. nesne bölünmüş geldiyse) tam JSON'dan tamamla.
    const all: any[] = Array.isArray(parsed?.sahneler) ? parsed.sahneler : [];
    all.slice(parser.count).forEach(enqueue);

    if (!parser.count && !all.length) {
      if (!retriedJson) {
        retriedJson = true;
        console.warn(`JSON alınamadı, yeniden isteniyor: ${content.slice(0, 160).replace(/\s+/g, ' ')}`);
        messages.push({ role: 'assistant', content });
        // Model bu düzeltmeye "haklısınız, bundan sonra JSON vereceğim" diye cevap verip onu seslendiriyordu.
        messages.push({
          role: 'user',
          content: '[Sistem notu: Önceki cevabın şemaya uygun JSON değildi. Aynı cevabı, içeriğini değiştirmeden, yalnızca şemaya uygun JSON olarak yeniden yaz. Bu düzeltmeden, formattan ya da JSON\'dan hiç bahsetme; özür dileme.]',
        });
        continue;
      }
      // Son çare: düz metni tek sahne olarak göster.
      enqueue({ ses: content.slice(0, 400), gorsel: { tip: 'ikon', ikon: 'sparkles', baslik: 'Jarvis' } });
      if (fal) enqueue(FAL_FINAL);
      return finish(content);
    }
    // Model fotoğrafta telve görüp fal baktıysa ("fal": true) son cümle yine sunucudan
    if (fal || parsed?.fal === true) enqueue(FAL_FINAL);
    return finish(typeof parsed?.detay === 'string' ? parsed.detay : '');
  }
  throw new Error('Çok fazla tur; cevap üretilemedi');
}
