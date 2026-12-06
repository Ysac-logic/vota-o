import path from 'node:path';
import { carregarConfig } from '../server/config.js';
import { abrirBanco, nomeBackup } from '../server/db.js';

const config = carregarConfig();
const db = abrirBanco(path.join(config.dirDados, 'urna.db'));
console.log(db.backup(path.join(config.dirDados, 'backups', nomeBackup('manual'))));
console.log('Guarde também o arquivo chave.key (ou a CHAVE_SECRETA) em local separado.');
db.fechar();
