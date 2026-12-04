/**
 * Google Apps Script — Auto-Simpan Berkas Disetujui Kepala Sekolah
 * Arsip Ajar Paudqu Attakwin
 *
 * Cara pasang (sekali saja):
 * 1. Buka https://script.google.com dengan akun Google pemilik folder Drive sekolah.
 * 2. Buat "Project baru", hapus kode bawaan, lalu tempel seluruh kode ini dan Simpan.
 * 3. (Opsional) Jika ingin menambah kode rahasia, buka Project Settings -> Script Properties,
 *    tambahkan key: WEBHOOK_SECRET dengan nilai acak (harus sama dengan GOOGLE_DRIVE_WEBHOOK_SECRET di Vercel).
 * 4. Klik "Deploy" -> "New deployment" -> pilih type "Web app".
 *    - Execute as: Me (akun Google pemilik Drive)
 *    - Who has access: Anyone
 * 5. Klik Deploy, izinkan akses Google Drive, lalu salin URL Web app (.../exec)
 *    ke Environment Variable Vercel: GOOGLE_DRIVE_WEBHOOK_URL
 */

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function getOrCreateSubfolder(parentFolder, name) {
  var safeName = String(name || 'Folder').trim() || 'Folder';
  var existing = parentFolder.getFoldersByName(safeName);
  if (existing.hasNext()) {
    return existing.next();
  }
  return parentFolder.createFolder(safeName);
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'Payload kosong.' });
    }

    var data = JSON.parse(e.postData.contents);
    var props = PropertiesService.getScriptProperties();
    var expectedSecret = props.getProperty('WEBHOOK_SECRET');
    if (expectedSecret && data.secret !== expectedSecret) {
      return jsonResponse({ ok: false, error: 'Secret webhook tidak cocok.' });
    }

    var rootFolderId = data.rootFolderId || props.getProperty('ROOT_FOLDER_ID') || '';
    var parentFolder = rootFolderId
      ? DriveApp.getFolderById(String(rootFolderId).trim())
      : DriveApp.getRootFolder();

    var segments = Array.isArray(data.folderSegments)
      ? data.folderSegments
      : ['PAUDQU', String(new Date().getFullYear()), 'Arsip'];

    var currentFolder = parentFolder;
    for (var i = 0; i < segments.length; i++) {
      currentFolder = getOrCreateSubfolder(currentFolder, segments[i]);
    }

    var fileName = String(data.fileName || 'dokumen').trim() || 'dokumen';
    var mimeType = String(data.mimeType || 'application/octet-stream');
    var bytes = Utilities.base64Decode(String(data.fileBase64 || ''));
    var blob = Utilities.newBlob(bytes, mimeType, fileName);

    var created = currentFolder.createFile(blob);
    return jsonResponse({
      ok: true,
      fileId: created.getId(),
      webViewLink: created.getUrl(),
      folderId: currentFolder.getId(),
      folderUrl: currentFolder.getUrl(),
      folderPath: segments.join(' / '),
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}
