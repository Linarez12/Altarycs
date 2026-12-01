// Pone el ícono de Altarycs dentro de Altarycs.exe cuando se compila desde Linux/macOS
// (en Windows electron-builder ya lo hace con rcedit). Usa "resedit", 100% JavaScript.
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32' || process.platform === 'win32') return;
  const ResEdit = await import('resedit');
  const PELibrary = await import('pe-library');
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const icoFile = path.join(context.packager.info.projectDir, 'build', 'icon.ico');
  const data = fs.readFileSync(exe);
  const pe = PELibrary.NtExecutable.from(data, { ignoreCert: true });
  const res = PELibrary.NtExecutableResource.from(pe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoFile));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const ids = groups.length ? groups.map(g => g.id) : [1];
  const lang = groups[0]?.lang ?? 1033;
  for (const id of ids) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, ico.icons.map(i => i.data));
  // Datos de versión (lo que se ve en Propiedades del .exe)
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  if (vi) {
    const v = context.packager.appInfo.version.split('.').map(Number);
    vi.setFileVersion(v[0], v[1], v[2], 0); vi.setProductVersion(v[0], v[1], v[2], 0);
    vi.setStringValues({ lang: 1033, codepage: 1200 }, { FileDescription: 'Altarycs — Proyección y Letras en Vivo', ProductName: 'Altarycs', CompanyName: 'Altarycs', OriginalFilename: 'Altarycs.exe', InternalName: 'Altarycs', LegalCopyright: 'Altarycs — Licencia MIT' });
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(pe);
  fs.writeFileSync(exe, Buffer.from(pe.generate()));
  console.log('  • ícono de Altarycs aplicado a', path.basename(exe));
};
