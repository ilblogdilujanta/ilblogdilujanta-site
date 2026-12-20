import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const stato = 'pdf-generati/stato-immagini.json';

function elenco(dir) {
  return fs.readdirSync(dir, {withFileTypes:true}).flatMap(e => {
    const p = path.join(dir,e.name);
    return e.isDirectory() ? elenco(p) : e.isFile() ? [p] : [];
  });
}

function hash(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function nomeBase(file) {
  return path.basename(file,'.md')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g,'-')
    .replace(/^-|-$/g,'')
    .slice(0,90);
}

function normalizza(testo) {
  return testo.replace(/(?:%[0-9a-f]{2})+/gi,s => {
    try { return decodeURIComponent(s); }
    catch { return s; }
  }).replace(/&amp;/g,'&').normalize('NFC');
}

const foto = elenco('public')
  .filter(p => /\.(jpg|jpeg|png|webp|gif|svg|avif|bmp|tiff?)$/i.test(p))
  .map(p => ({
    percorso: p.slice(7).normalize('NFC'),
    hash: hash(fs.readFileSync(p))
  }));

const articoli = elenco('src/content/articoli')
  .filter(p => p.endsWith('.md'));

const nuovo = {};

for (const file of articoli) {
  const testo = normalizza(fs.readFileSync(file,'utf8'));
  const riferimenti = foto.filter(f =>
    testo.includes(f.percorso) ||
    testo.includes('](' + path.basename(f.percorso) + ')') ||
    testo.includes('src="' + path.basename(f.percorso) + '"')
  );
  nuovo[file] = hash(JSON.stringify(
    riferimenti.sort((a,b) => a.percorso.localeCompare(b.percorso))
  ));
}

function salvaStato() {
  fs.mkdirSync('pdf-generati',{recursive:true});
  fs.writeFileSync(stato,JSON.stringify(nuovo,null,2)+'\n');
}

if (process.argv.includes('--inizializza-immagini')) {
  salvaStato();
  console.log('Stato delle immagini registrato.');
  process.exit(0);
}

const precedente = fs.existsSync(stato)
  ? JSON.parse(fs.readFileSync(stato,'utf8'))
  : {};

const backup = fs.mkdtempSync(path.join(os.tmpdir(),'pdf-backup-'));
const invalidati = [];

try {
  for (const file of articoli) {
    if (precedente[file] !== nuovo[file]) {
      const pdf = path.join('public/pdf',nomeBase(file)+'-con-foto.pdf');

      if (fs.existsSync(pdf)) {
        const copia = path.join(backup,path.basename(pdf));
        fs.copyFileSync(pdf,copia);
        invalidati.push({pdf,copia});
        fs.unlinkSync(pdf);
      }
    }
  }

  execFileSync('npm',['run','build'],{stdio:'inherit'});

  execFileSync('node',['scripts/genera-archivio-pdf.mjs'],{
    stdio:'inherit'
  });

  execFileSync('npm',['run','build'],{stdio:'inherit'});

  salvaStato();
  console.log('Aggiornamento automatico PDF completato.');

} catch (errore) {
  for (const {pdf,copia} of invalidati) {
    fs.copyFileSync(copia,pdf);
  }
  throw errore;
} finally {
  fs.rmSync(backup,{recursive:true,force:true});
}
