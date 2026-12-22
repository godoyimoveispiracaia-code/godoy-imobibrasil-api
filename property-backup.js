import { createCipheriv, createHmac, randomBytes } from 'node:crypto';

const context='godoyimoveispiracaia.com.br/backup/v2';
// The random proof is only inside the authenticated ciphertext. A client must be
// able to open the backup for this plan before the service accepts an approval.
export function sealBackup(data,key){
 if(typeof key!=='string'||key.length<32)throw new Error('invalid_backup_key');
 const iv=randomBytes(12);
 const derived=createHmac('sha256',key).update(context).digest();
 const cipher=createCipheriv('aes-256-gcm',derived,iv);
 cipher.setAAD(Buffer.from(context));
 const bytes=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final(),cipher.getAuthTag()]);
 return 'GODOY2.'+iv.toString('base64url')+'.'+bytes.toString('base64url');
}
