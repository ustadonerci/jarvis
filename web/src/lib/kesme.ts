// Söze girme (kesme) algılaması: Jarvis konuşurken kullanıcı konuşursa sesi kesmek için.
// Saf bir modül: mikrofon ve çıkış seviyelerini (RMS, 0–1) alır, "kesildi" kararı verir. Ses donanımına bağlı değil,
// bu yüzden sentetik seviye dizileriyle test edilebilir.
//
// Karar kuralları:
//  - İlk `isinmaMs` (varsayılan 400 ms): karar yok; bu sürede gürültü tabanı öğrenilir. Yankı iptali de bu sürede
//    oturur.
//  - Eşik = max(taban × k, çıkış seviyesi × bağlaşım, mutlak en az). Çıkış seviyesi (Jarvis'in kendi sesi) eşiği
//    yükseltir: hoparlörden geri gelen ses kesme sayılmaz. Hassasiyet k'yi belirler.
//  - Eşik `surMs` (varsayılan 300 ms) boyunca kesintisiz aşılmalı. Tek ani ses (tık, alkış, öksürük) bu süreyi
//    tamamlayamaz ve sayılmaz.
//  - Bir kez tetiklenirse dedektör kendini kilitler; yeniden başlatmak için `reset()`.

export type Hassasiyet = 'dusuk' | 'orta' | 'yuksek';

export const HASSASIYET_ETIKET: Record<Hassasiyet, string> = {
  dusuk: 'Düşük (yalnız net, yüksek sesli konuşma)',
  orta: 'Orta (önerilen)',
  yuksek: 'Yüksek (fısıltıya yakın sesleri de algılar)',
};

/** Gürültü tabanının kaç katı konuşma sayılır */
const K: Record<Hassasiyet, number> = { dusuk: 4, orta: 3, yuksek: 2 };
/** Çıkış (Jarvis'in sesi) seviyesinin mikrofona yansıyan oranı: yankı bu kadar sayılır */
export const YANKI_BAGLASIM = 0.6;
/** Eşiğin hiçbir zaman bu değerin altına inmediği (çok sessiz odada yanlış tetiklemeyi önler) */
export const MUTLAK_TABAN = 0.02;

export interface KesmeAyar {
  hassasiyet: Hassasiyet;
  /** Karar verilmeden önce öğrenme süresi (ms) */
  isinmaMs?: number;
  /** Eşiğin kesintisiz aşılması gereken süre (ms) */
  surMs?: number;
}

export class KesmeDedektoru {
  private ilk: number | null = null;
  private floor = 0;
  private ustBaslangic: number | null = null;
  private kilit = false;
  private readonly k: number;
  private readonly isinma: number;
  private readonly sur: number;

  constructor(ayar: KesmeAyar) {
    this.k = K[ayar.hassasiyet];
    this.isinma = ayar.isinmaMs ?? 400;
    this.sur = ayar.surMs ?? 300;
  }

  reset(): void {
    this.ilk = null;
    this.floor = 0;
    this.ustBaslangic = null;
    this.kilit = false;
  }

  /** Güncel eşik (tanılama için). Taban henüz öğrenilmediyse mutlak tabanı döndürür. */
  esik(cikisRms: number): number {
    return Math.max(MUTLAK_TABAN, this.floor * this.k, cikisRms * YANKI_BAGLASIM);
  }

  /**
   * Bir ölçüm. mic: mikrofon RMS, cikis: Jarvis'in çıkış RMS'i (bilinmiyorsa 0), t: ms (artan).
   * Kesme kararı verirse true döner (yalnız bir kez).
   */
  feed(mic: number, cikis: number, t: number): boolean {
    if (this.kilit) return false;
    if (this.ilk === null) { this.ilk = t; this.floor = mic; }
    const esikOnce = this.esik(cikis);
    // Taban: düşüşte hemen iner; yükselişte yavaş çıkar, ama yalnız eşiğin altındaki ölçümlerle. Konuşma sırasında
    // taban yükselirse eşik de yükselir ve kullanıcının sesi kendi eşiğinin altında kalırdı.
    if (mic < this.floor) this.floor = mic;
    else if (mic <= esikOnce) this.floor += (mic - this.floor) * 0.02;
    if (t - this.ilk < this.isinma) return false;
    const esik = this.esik(cikis);
    if (mic > esik) {
      if (this.ustBaslangic === null) this.ustBaslangic = t;
      if (t - this.ustBaslangic >= this.sur) { this.kilit = true; return true; }
    } else {
      this.ustBaslangic = null;
    }
    return false;
  }
}
