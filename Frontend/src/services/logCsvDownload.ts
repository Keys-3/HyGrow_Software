function downloadFile(filename: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadLogCsv(filename: string, contents: string) {
  downloadFile(filename, new Blob([contents], { type: 'text/csv;charset=utf-8;' }));
}

export async function downloadLogJson(filename: string, contents: string) {
  downloadFile(filename, new Blob([contents], { type: 'application/json;charset=utf-8;' }));
}

export async function downloadLogArchive(filename: string, contents: Uint8Array) {
  downloadFile(filename, new Blob([new Uint8Array(contents).buffer], { type: 'application/zip' }));
}
