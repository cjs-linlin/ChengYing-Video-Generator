function exportName(record) {
  const raw = (typeof record?.settings?.coverTitle === 'string' && record.settings.coverTitle.trim()) || (typeof record?.name === 'string' && record.name.trim()) || '短视频成品';
  let name = Array.from(raw.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, ' ').replace(/\s+/gu, ' ').trim()).slice(0, 60).join('').replace(/[. ]+$/g, '').trim();
  if (!name || /^\.+$/.test(name)) name = '短视频成品';
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)) name = `_${name}`;
  return name;
}
async function createUniqueExportDirectory(fs, path, directory, title) {
  for (let i=1; i<=10000; i++) {
    const target = path.join(directory, i===1 ? title : `${title} (${i})`);
    try { await fs.mkdir(target); return target; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  throw new Error('同名导出目录过多，请更换导出位置。');
}
module.exports = { exportName, createUniqueExportDirectory };
