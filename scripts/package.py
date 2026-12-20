from pathlib import Path
import zipfile,re
ROOT=Path(__file__).resolve().parents[1]
def package(target=None):
 target=Path(target) if target else ROOT.parent/'smart-home-remise.zip'
 with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED) as z:
  for p in ROOT.rglob('*'):
   if not p.is_file():continue
   rel=p.relative_to(ROOT)
   if any(x in {'node_modules','dist','tmp','backups','output','data','.secrets','.git','__pycache__'} for x in rel.parts):continue
   if rel.parts[0]=='certs' and p.suffix!='.ext':continue
   if (p.name.startswith('.env') and p.name!='.env.example') or p.name=='mosquitto.local.conf' or '.db' in p.name or p.suffix in {'.zip','.log','.key','.pem','.csr','.srl','.pyc','.sqlite'}:continue
   z.write(p,str(Path('smart-home')/rel))
 with zipfile.ZipFile(target) as z:
  for n in z.namelist():
   assert not re.search(rb'-----BEGIN (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----',z.read(n)),n
  secret=(ROOT/'.secrets/admin-password.txt').read_bytes().strip() if (ROOT/'.secrets/admin-password.txt').exists() else None
  if secret:assert all(secret not in z.read(n) for n in z.namelist())
  print('ZIP verifie :',len(z.namelist()),'fichiers')
 return target
if __name__=='__main__':package()
