import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// Testira pravi kod iz index.html (blok između oznaka), bez kopije logike.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const OD = '// [PRAKTIKANTICA-NA-PRIJAVI:POČETAK]', DO = '// [PRAKTIKANTICA-NA-PRIJAVI:KRAJ]';
function ucitaj() {
  const a = html.indexOf(OD), b = html.indexOf(DO);
  assert.ok(a > 0 && b > a, 'blok koda mora postojati u index.html');
  const s = { Date, setTimeout, clearTimeout, Promise, Error };
  vm.runInNewContext(html.slice(a, b) + '\nthis.ukljuci=ukljuciPraktikanticu;this.spremi=spremiPraktikanticu;', s);
  return s;
}
const cisto = x => JSON.parse(JSON.stringify(x));
const meta = { id: 'novi1', at: '2026-12-14T10:00:00.000Z' };
const EKIPA = [
  { id: 'a', name: 'ANA TESTIĆ', role: 'djelatnica', salonId: 'savska' },
  { id: 'b', name: 'BEA PROBNA', role: 'praktikantica', salonId: 'savska', hidden: true },
  { id: 'c', name: 'CVITA STARA', role: 'djelatnica', salonId: 'savska', hidden: true },
  { id: 'd', name: 'DORA DRUGA', role: 'praktikantica', salonId: 'dobojska' },
];

test('nova praktikantica ide u salon prijave, velikim slovima i s ulogom praktikantica', () => {
  const r = cisto(ucitaj().ukljuci(EKIPA, '  lana   novak ', 'savska', meta));
  assert.equal(r.status, 'dodana');
  assert.equal(r.staff.length, 5);
  assert.deepEqual(r.staff.slice(0, 4), EKIPA);
  const n = r.staff[4];
  assert.equal(n.id, 'novi1'); assert.equal(n.name, 'LANA NOVAK');
  assert.equal(n.role, 'praktikantica'); assert.equal(n.salonId, 'savska');
  assert.equal(n.roleHistory.length, 1);
  assert.equal(n.roleHistory[0].role, 'praktikantica');
  assert.equal(n.roleHistory[0].from, null); assert.equal(n.roleHistory[0].to, null);
  assert.equal(n.roleHistory[0].by, 'salon:savska'); assert.equal(n.roleHistory[0].at, meta.at);
});

test('traži ime i prezime', () => {
  const { ukljuci } = ucitaj();
  for (const ime of ['', '   ', 'Lana', 'L', '12 34', 'Lana 2']) {
    const r = cisto(ukljuci(EKIPA, ime, 'savska', meta));
    assert.equal(r.status, 'ime'); assert.equal(r.staff, null);
  }
  assert.equal(ukljuci(EKIPA, 'Ana-Marija Šarić Đukić', 'savska', meta).status, 'dodana');
});

test('ista osoba se ne upisuje dvaput, ni bez kvačica', () => {
  const { ukljuci } = ucitaj();
  for (const ime of ['Ana Testić', 'ana testic', ' ANA  TESTIĆ ']) {
    const r = cisto(ukljuci(EKIPA, ime, 'savska', meta));
    assert.equal(r.status, 'postoji'); assert.equal(r.name, 'ANA TESTIĆ'); assert.equal(r.staff, null);
  }
});

test('skrivena praktikantica istog salona ponovno se prikaže, bez novog zapisa', () => {
  const r = cisto(ucitaj().ukljuci(EKIPA, 'Bea Probna', 'savska', meta));
  assert.equal(r.status, 'vracena'); assert.equal(r.staff.length, 4);
  assert.equal(r.staff[1].id, 'b'); assert.equal(r.staff[1].hidden, false);
  assert.deepEqual([r.staff[0], r.staff[2], r.staff[3]], [EKIPA[0], EKIPA[2], EKIPA[3]]);
});

test('skrivenu djelatnicu i osobu iz drugog salona može srediti samo Maja', () => {
  const { ukljuci } = ucitaj();
  for (const ime of ['Cvita Stara', 'Dora Druga']) {
    const r = cisto(ukljuci(EKIPA, ime, 'savska', meta));
    assert.equal(r.status, 'maja'); assert.equal(r.staff, null);
  }
});

test('iz administratorske prijave i bez salona se ne dodaje', () => {
  const { ukljuci } = ucitaj();
  for (const s of ['all', '', undefined]) assert.equal(ukljuci(EKIPA, 'Lana Novak', s, meta).status, 'salon');
});

// Lažna baza: transakcija prvo dobije zastarjelu vrijednost, pa pravu (kao Firebase).
function baza(stvarno, { prvi = null, greska = null, sutnja = false } = {}) {
  const b = { stanje: stvarno, put: null, ref(p) { b.put = p; return { transaction(promjena, gotovo, lokalno) {
    b.lokalno = lokalno;
    if (sutnja) return new Promise(() => {});
    if (greska) return Promise.reject(greska);
    promjena(prvi);
    const v = promjena(b.stanje);
    if (v === undefined) return Promise.resolve({ committed: false, snapshot: { val: () => b.stanje } });
    b.stanje = v; return Promise.resolve({ committed: true, snapshot: { val: () => v } });
  } }; } };
  return b;
}

test('spremanje računa s popisom iz baze, ne sa zastarjelim popisom uređaja', async () => {
  const { spremi } = ucitaj();
  const noviji = [...EKIPA, { id: 'e', name: 'EVA NOVIJA', role: 'praktikantica', salonId: 'savska' }];
  const b = baza(noviji);
  const r = await spremi({ db: b, put: 'sint/staff', ime: 'Lana Novak', salonId: 'savska', ...meta });
  assert.equal(r.status, 'dodana'); assert.equal(b.put, 'sint/staff'); assert.equal(b.lokalno, false);
  assert.deepEqual(cisto(b.stanje).map(s => s.name), ['ANA TESTIĆ', 'BEA PROBNA', 'CVITA STARA', 'DORA DRUGA', 'EVA NOVIJA', 'LANA NOVAK']);
  assert.equal(cisto(r.staff).length, 6);
});

test('ako je osoba u međuvremenu dodana s drugog uređaja, baza ostaje ista', async () => {
  const { spremi } = ucitaj();
  const noviji = [...EKIPA, { id: 'e', name: 'LANA NOVAK', role: 'praktikantica', salonId: 'savska' }];
  const b = baza(noviji);
  const r = await spremi({ db: b, put: 'sint/staff', ime: 'Lana Novak', salonId: 'savska', ...meta });
  assert.equal(r.status, 'postoji'); assert.equal(b.stanje, noviji);
});

test('popis spremljen kao objekt se pročita i ne izgubi nikoga', async () => {
  const { spremi } = ucitaj();
  const b = baza({ 0: EKIPA[0], 2: EKIPA[3] });
  const r = await spremi({ db: b, put: 'sint/staff', ime: 'Lana Novak', salonId: 'savska', ...meta });
  assert.equal(r.status, 'dodana');
  assert.deepEqual(cisto(b.stanje).map(s => s.name), ['ANA TESTIĆ', 'DORA DRUGA', 'LANA NOVAK']);
});

test('bez baze, kod odbijenog upisa i kod šutnje javlja grešku, nikad „dodana”', async () => {
  const { spremi } = ucitaj();
  const o = { put: 'sint/staff', ime: 'Lana Novak', salonId: 'savska', ...meta };
  assert.equal((await spremi({ ...o, db: null })).status, 'greska');
  assert.equal((await spremi({ ...o, db: baza(EKIPA, { greska: new Error('PERMISSION_DENIED') }) })).status, 'greska');
  assert.equal((await spremi({ ...o, db: baza(EKIPA, { sutnja: true }), cekaj: 20 })).status, 'nepoznato');
});

test('gumb postoji na ekranu „Tko unosi?” i koristi ovo spremanje', () => {
  const a = html.indexOf('>Tko unosi?</div>'), b = html.indexOf('<div className="nav-bar">', a);
  const ekran = html.slice(a, b);
  assert.match(ekran, /<DodajPraktikanticu\b/);
  assert.match(html, /function DodajPraktikanticu\(/);
});
