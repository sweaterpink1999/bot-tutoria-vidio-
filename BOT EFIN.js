const ADMIN_ID = "1386780002";
const ADMIN_USERNAME = "SARAH_PRIVATE_VIP";

const VIDEO_KEY = "evinxxx:videos:all";
const PHOTO_KEY = "evinxxx:photos:all";
const MIGRATION_KEY = "evinxxx:migration:completed";

const TOPUP_PACKAGES = {
  "5000": { price: 5000, points: 5 },
  "10000": { price: 10000, points: 10 },
  "20000": { price: 20000, points: 25 }
};

const DEFAULT_PHOTO_PRICE = 5;
const DEFAULT_VIDEO_PRICE = 10;
const PRICE_KEY = "evinxxx:content:prices";

// ==============================
// TELEGRAM API
// ==============================

async function telegram(method, data, env) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    }
  );

  const result = await response.json();

  if (!result.ok) {
    console.error("TELEGRAM ERROR:", method, result);
  }

  return result;
}


// ==============================
// AUTO BLUR PREVIEW
// ==============================

// Mengambil foto dari Telegram, menerapkan blur melalui Cloudflare Image
// Resizing, lalu mengunggah hasilnya kembali ke Telegram sebagai preview.
async function createBlurredPreview(sourceFileId, env) {
  const fileInfo = await telegram("getFile", { file_id: sourceFileId }, env);
  const filePath = fileInfo.result?.file_path;

  if (!fileInfo.ok || !filePath) {
    throw new Error("Gagal mengambil file foto dari Telegram.");
  }

  const sourceUrl =
    `https://api.telegram.org/file/bot${env.BOT_TOKEN}/${filePath}`;

  const transformed = await fetch(sourceUrl, {
    cf: {
      image: {
        blur: 70,
        quality: 78,
        format: "jpeg"
      }
    }
  });

  if (!transformed.ok) {
    throw new Error(`Cloudflare gagal membuat blur: HTTP ${transformed.status}`);
  }

  const imageBlob = await transformed.blob();
  if (!imageBlob.size) {
    throw new Error("Hasil blur kosong.");
  }

  const form = new FormData();
  form.append("chat_id", ADMIN_ID);
  form.append("photo", imageBlob, "evinxxx-preview-blur.jpg");
  form.append("disable_notification", "true");
  form.append("caption", "✅ Preview blur otomatis berhasil dibuat.");

  const uploaded = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/sendPhoto`,
    { method: "POST", body: form }
  );
  const result = await uploaded.json();

  if (!result.ok) {
    console.error("UPLOAD BLUR PREVIEW ERROR:", result);
    throw new Error("Gagal menyimpan preview blur ke Telegram.");
  }

  const photos = result.result?.photo || [];
  const largest = photos[photos.length - 1];

  if (!largest?.file_id) {
    throw new Error("Telegram tidak mengembalikan file_id preview.");
  }

  return largest.file_id;
}

async function ensurePhotoBlurred(photo, env) {
  if (photo.preview_file_id && photo.preview_blurred === true) return;

  const source = photo.preview_file_id || photo.file_id;
  if (!source) return;

  const blurredId = await createBlurredPreview(source, env);
  if (photo.preview_file_id) {
    photo.preview_source_file_id = photo.preview_file_id;
  }
  photo.preview_file_id = blurredId;
  photo.preview_blurred = true;

  const allPhotos = await getPhotos(env);
  const index = allPhotos.findIndex(item => String(item.id) === String(photo.id));
  if (index !== -1) {
    allPhotos[index] = { ...allPhotos[index], ...photo };
    await putJSON(PHOTO_KEY, allPhotos, env);
  }
}

async function ensureVideoBlurred(video, env) {
  if (video.thumbnail && video.thumbnail_blurred === true) return;
  if (!video.thumbnail) return;

  const source = video.thumbnail;
  const blurredId = await createBlurredPreview(source, env);
  video.thumbnail_source_file_id = source;
  video.thumbnail = blurredId;
  video.thumbnail_blurred = true;

  const allVideos = await getVideos(env);
  const index = allVideos.findIndex(item => String(item.id) === String(video.id));
  if (index !== -1) {
    allVideos[index] = { ...allVideos[index], ...video };
    await putJSON(VIDEO_KEY, allVideos, env);
  }
}

function isAdmin(id) {
  return String(id) === ADMIN_ID;
}

function userInfo(user) {
  return {
    id: String(user.id),
    username: user.username || "",
    name: [user.first_name, user.last_name].filter(Boolean).join(" ") || "Tanpa nama"
  };
}

function displayUser(user) {
  const username = user.username
    ? "@" + user.username
    : "(tidak memiliki username)";

  return `${user.name}\nUsername: ${username}\nUser ID: ${user.id}`;
}

function makeId(prefix) {
  return prefix + Date.now().toString() + Math.floor(Math.random() * 1000);
}

// ==============================
// DATABASE
// ==============================

async function getJSON(key, env, fallback = null) {
  const value = await env.VIDEO_KV.get(key);
  if (!value) return fallback;

  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

async function putJSON(key, value, env) {
  await env.VIDEO_KV.put(key, JSON.stringify(value));
}

async function getData(key, env) {
  const value = await getJSON(key, env, []);
  return Array.isArray(value) ? value : [];
}

async function getVideos(env) {
  const current = await env.VIDEO_KV.get(VIDEO_KEY);

  if (current !== null) {
    return getData(VIDEO_KEY, env);
  }

  if (await env.VIDEO_KV.get(MIGRATION_KEY) === "yes") {
    return [];
  }

  let oldVideos = [];

  for (const key of [
    `videos:${ADMIN_ID}`,
    `videos${ADMIN_ID}`
  ]) {
    const oldData = await getJSON(key, env, null);

    if (Array.isArray(oldData)) {
      oldVideos = oldData;
      break;
    }
  }

  await putJSON(VIDEO_KEY, oldVideos, env);
  await env.VIDEO_KV.put(MIGRATION_KEY, "yes");

  return oldVideos;
}

async function getPhotos(env) {
  return getData(PHOTO_KEY, env);
}

async function getContentPrices(env) {
  const saved = await getJSON(PRICE_KEY, env, {});
  return {
    photo: Number.isInteger(Number(saved.photo)) && Number(saved.photo) > 0
      ? Number(saved.photo) : DEFAULT_PHOTO_PRICE,
    video: Number.isInteger(Number(saved.video)) && Number(saved.video) > 0
      ? Number(saved.video) : DEFAULT_VIDEO_PRICE
  };
}

async function setContentPrice(type, amount, env) {
  const prices = await getContentPrices(env);
  prices[type] = amount;
  await putJSON(PRICE_KEY, prices, env);
  return prices;
}

async function getBalance(userId, env) {
  return Number(
    await env.VIDEO_KV.get(`evinxxx:balance:${userId}`) || 0
  );
}

async function setBalance(userId, points, env) {
  await env.VIDEO_KV.put(
    `evinxxx:balance:${userId}`,
    String(Math.max(0, points))
  );
}

async function getPurchases(userId, env) {
  return getJSON(`evinxxx:purchases:${userId}`, env, {
    videos: [],
    photos: []
  });
}

async function savePurchase(userId, type, id, env) {
  const purchases = await getPurchases(userId, env);
  const list = type === "video" ? purchases.videos : purchases.photos;

  if (!list.includes(String(id))) {
    list.push(String(id));
  }

  await putJSON(`evinxxx:purchases:${userId}`, purchases, env);
}

// ==============================
// USER STATE
// ==============================

async function setState(chatId, state, env) {
  await putJSON(`evinxxx:state:${chatId}`, state, env);
}

async function getState(chatId, env) {
  return getJSON(`evinxxx:state:${chatId}`, env, null);
}

async function clearState(chatId, env) {
  await env.VIDEO_KV.delete(`evinxxx:state:${chatId}`);
}

// ==============================
// MENUS
// ==============================

function mainMenu(admin) {
  const keyboard = [];

  keyboard.push([
    { text: "🎬 Galeri Video" },
    { text: "🖼️ Galeri Foto" }
  ]);

  keyboard.push([
    { text: "💰 Saldo Poin" },
    { text: "🛒 Top Up Poin" }
  ]);

  keyboard.push([
    { text: "📜 Riwayat Order" },
    { text: "🔓 Konten Saya" }
  ]);

  if (admin) {
    keyboard.push([
      { text: "📋 Order Menunggu" },
      { text: "💲 Harga Konten" }
    ]);

    keyboard.push([
      { text: "👤 Cek Saldo" },
      { text: "➕ Tambah Poin" }
    ]);

    keyboard.push([
      { text: "➖ Kurangi Poin" }
    ]);

    keyboard.push([
      { text: "📥 Tambah Video" },
      { text: "📸 Tambah Foto" }
    ]);

    keyboard.push([
      { text: "🖼️ Tambah Thumbnail" }
    ]);

    keyboard.push([
      { text: "✏️ Edit Judul Video" },
      { text: "✏️ Edit Judul Foto" }
    ]);

    keyboard.push([
      { text: "🗑 Hapus Video" },
      { text: "🗑 Hapus Foto" }
    ]);
  }

  return {
    keyboard,
    resize_keyboard: true
  };
}

async function showMenu(chatId, userId, env) {
  await telegram("sendMessage", {
    chat_id: chatId,
    text: "🎬 EVINXXX PREMIUM\n\nSelamat datang!\nSilakan pilih menu.",
    reply_markup: mainMenu(isAdmin(userId))
  }, env);
}

// ==============================
// TOP UP ORDER
// ==============================

async function showTopupMenu(chatId, env) {
  await telegram("sendMessage", {
    chat_id: chatId,
    text:
      "💰 PILIH PAKET TOP UP\n\n" +
      "Rp5.000 = 5 poin\n" +
      "Rp10.000 = 10 poin\n" +
      "Rp20.000 = 25 poin\n\n" +
      "Pilih paket yang ingin dibeli:",
    reply_markup: {
      inline_keyboard: [
        [{ text: "Rp5.000 - 5 Poin", callback_data: "topup:5000" }],
        [{ text: "Rp10.000 - 10 Poin", callback_data: "topup:10000" }],
        [{ text: "Rp20.000 - 25 Poin", callback_data: "topup:20000" }]
      ]
    }
  }, env);
}

async function createTopupOrder(query, amount, env) {
  const user = userInfo(query.from);
  const pack = TOPUP_PACKAGES[amount];

  if (!pack) return;

  const orderId = makeId("EVIN");
  const order = {
    id: orderId,
    user,
    price: pack.price,
    points: pack.points,
    status: "pending",
    created: new Date().toISOString()
  };

  await putJSON(`evinxxx:order:${orderId}`, order, env);

  const history = await getJSON(
    `evinxxx:orders:${user.id}`, env, []
  );

  history.unshift(orderId);
  await putJSON(`evinxxx:orders:${user.id}`, history, env);

  await telegram("sendMessage", {
    chat_id: query.message.chat.id,
    text:
      "✅ ORDER TOP UP DIBUAT\n\n" +
      `Nomor order: ${orderId}\n` +
      `Paket: Rp${pack.price.toLocaleString("id-ID")}\n` +
      `Poin: ${pack.points}\n\n` +
      "Identitas Telegram:\n" +
      displayUser(user) +
      "\n\nSilakan hubungi admin untuk pembayaran dan kirim bukti pembayaran.\n" +
      `Admin: @${ADMIN_USERNAME}\n\n` +
      "Order akan tetap menunggu sampai admin memprosesnya.",
    reply_markup: {
      inline_keyboard: [[
        {
          text: "💬 Chat Admin",
          url: `https://t.me/${ADMIN_USERNAME}`
        }
      ]]
    }
  }, env);

  await telegram("sendMessage", {
    chat_id: ADMIN_ID,
    text:
      "🛒 ORDER TOP UP BARU\n\n" +
      `Nomor: ${orderId}\n` +
      `Paket: Rp${pack.price.toLocaleString("id-ID")}\n` +
      `Poin: ${pack.points}\n\n` +
      "Identitas pelanggan:\n" +
      displayUser(user) +
      "\n\nStatus: MENUNGGU ACC",
    reply_markup: {
      inline_keyboard: [[
        { text: "✅ ACC", callback_data: `acc:${orderId}` },
        { text: "❌ TOLAK", callback_data: `reject:${orderId}` }
      ]]
    }
  }, env);
}

// ==============================
// APPROVE / REJECT ORDER
// ==============================

async function processOrder(query, orderId, approve, env) {
  if (!isAdmin(query.from.id)) {
    await telegram("answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Khusus admin.",
      show_alert: true
    }, env);
    return;
  }

  const order = await getJSON(
    `evinxxx:order:${orderId}`, env, null
  );

  if (!order) {
    await telegram("answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Order tidak ditemukan.",
      show_alert: true
    }, env);
    return;
  }

  if (order.status !== "pending") {
    await telegram("answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Order sudah diproses sebelumnya.",
      show_alert: true
    }, env);
    return;
  }

  if (approve) {
    const balance = await getBalance(order.user.id, env);
    await setBalance(
      order.user.id,
      balance + order.points,
      env
    );

    order.status = "approved";
    order.approvedAt = new Date().toISOString();
  } else {
    order.status = "rejected";
    order.rejectedAt = new Date().toISOString();
  }

  order.processedBy = String(query.from.id);
  await putJSON(`evinxxx:order:${orderId}`, order, env);

  await telegram("editMessageReplyMarkup", {
    chat_id: query.message.chat.id,
    message_id: query.message.message_id,
    reply_markup: { inline_keyboard: [] }
  }, env);

  await telegram("sendMessage", {
    chat_id: ADMIN_ID,
    text: approve
      ? `✅ ORDER ${orderId} DISETUJUI.\n${order.points} poin diberikan kepada User ID ${order.user.id}.`
      : `❌ ORDER ${orderId} DITOLAK.`
  }, env);

  await telegram("sendMessage", {
    chat_id: order.user.id,
    text: approve
      ? `🎉 TOP UP BERHASIL DISETUJUI!\n\nOrder: ${orderId}\nPoin masuk: ${order.points}\nSaldo sekarang: ${await getBalance(order.user.id, env)} poin.`
      : `❌ Order ${orderId} ditolak admin.\nSilakan hubungi @${ADMIN_USERNAME} jika perlu klarifikasi.`
  }, env);
}

// ==============================
// CONTENT UNLOCK
// ==============================

async function unlockContent(query, type, id, env) {
  const userId = String(query.from.id);

  const items = type === "video"
    ? await getVideos(env)
    : await getPhotos(env);

  const item = items.find(v => String(v.id) === String(id));

  if (!item) {
    await telegram("sendMessage", {
      chat_id: query.message.chat.id,
      text: "❌ Konten tidak ditemukan."
    }, env);
    return;
  }

  const purchases = await getPurchases(userId, env);
  const purchased = type === "video"
    ? purchases.videos
    : purchases.photos;

  // Konten yang sudah dibeli bisa dibuka kembali gratis.
  if (purchased.includes(String(id))) {
    await deliverContent(query.message.chat.id, type, item, env);
    return;
  }

  const prices = await getContentPrices(env);
  const cost = type === "video" ? prices.video : prices.photo;
  const balance = await getBalance(userId, env);

  if (balance < cost) {
    await telegram("sendMessage", {
      chat_id: query.message.chat.id,
      text:
        "❌ POIN TIDAK MENCUKUPI\n\n" +
        `Harga konten: ${cost} poin\n` +
        `Saldo kamu: ${balance} poin\n` +
        `Kekurangan: ${cost - balance} poin\n\n` +
        "Silakan top up terlebih dahulu.",
      reply_markup: {
        inline_keyboard: [[
          { text: "💰 Top Up Poin", callback_data: "open_topup" }
        ]]
      }
    }, env);
    return;
  }

  // Potong saldo dan catat pembelian.
  await setBalance(userId, balance - cost, env);
  await savePurchase(userId, type, id, env);

  await deliverContent(query.message.chat.id, type, item, env);

  await telegram("sendMessage", {
    chat_id: query.message.chat.id,
    text: `✅ Berhasil membuka konten!\nPoin digunakan: ${cost}\nSisa saldo: ${balance - cost} poin.`
  }, env);
}

async function deliverContent(chatId, type, item, env) {
  if (type === "video") {
    await telegram("sendVideo", {
      chat_id: chatId,
      video: item.file_id,
      caption: `🎬 ${item.title}\n🆔 ID: ${item.id}`
    }, env);
  } else {
    await telegram("sendPhoto", {
      chat_id: chatId,
      photo: item.file_id,
      caption: `🖼️ ${item.title}\n🆔 ID: ${item.id}`
    }, env);
  }
}

// ==============================
// GALLERY PREVIEW
// ==============================

async function sendVideoList(chatId, userId, env, results = null) {
  const videos = results || await getVideos(env);

  if (!videos.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🎬 Belum ada video."
    }, env);
    return;
  }

  await telegram("sendMessage", {
    chat_id: chatId,
    text: `🎬 GALERI VIDEO\nTotal: ${videos.length}\n\nPreview gratis. Putar video menggunakan poin.`
  }, env);

  const purchases = await getPurchases(userId, env);
  const prices = await getContentPrices(env);

  for (const video of videos.slice(0, 20)) {
    const owned = purchases.videos.includes(String(video.id));

    const caption =
      `🎬 ${video.title || "Video"}\n` +
      `🆔 ID: ${video.id}\n` +
      `💰 Harga: ${prices.video} poin` +
      (owned ? "\n✅ Sudah dimiliki" : "");

    const buttons = [
      {
        text: "📋 Salin ID",
        copy_text: { text: String(video.id) }
      },
      {
        text: owned ? "▶️ Putar Lagi" : `🔓 Buka ${prices.video} Poin`,
        callback_data: `buyv:${video.id}`
      }
    ];

    if (video.thumbnail) {
      await ensureVideoBlurred(video, env);
      await telegram("sendPhoto", {
        chat_id: chatId,
        photo: video.thumbnail,
        caption,
        reply_markup: { inline_keyboard: [buttons] }
      }, env);
    } else {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: caption + "\n🖼️ Thumbnail belum tersedia.",
        reply_markup: { inline_keyboard: [buttons] }
      }, env);
    }
  }
}

async function sendPhotoList(chatId, userId, env, results = null) {
  const photos = results || await getPhotos(env);

  if (!photos.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🖼️ Belum ada foto."
    }, env);
    return;
  }

  await telegram("sendMessage", {
    chat_id: chatId,
    text: `🖼️ GALERI FOTO\nTotal: ${photos.length}\n\nPreview gratis. Foto asli dibuka dengan poin.`
  }, env);

  const purchases = await getPurchases(userId, env);
  const prices = await getContentPrices(env);

  for (const photo of photos.slice(0, 20)) {
    const owned = purchases.photos.includes(String(photo.id));

    await ensurePhotoBlurred(photo, env);
    const preview = photo.preview_file_id;

    const caption =
      `🖼️ ${photo.title || "Foto"}\n` +
      `🆔 ID: ${photo.id}\n` +
      `💰 Harga: ${prices.photo} poin` +
      (owned ? "\n✅ Sudah dimiliki" : "");

    await telegram("sendPhoto", {
      chat_id: chatId,
      photo: preview,
      caption,
      reply_markup: {
        inline_keyboard: [[
          {
            text: "📋 Salin ID",
            copy_text: { text: String(photo.id) }
          },
          {
            text: owned ? "🖼️ Lihat Lagi" : `🔓 Buka ${prices.photo} Poin`,
            callback_data: `buyp:${photo.id}`
          }
        ]]
      }
    }, env);
  }
}

// ==============================
// SEARCH
// ==============================

async function searchVideos(chatId, userId, keyword, env) {
  const term = keyword.toLowerCase().trim();
  const videos = await getVideos(env);

  const results = videos.filter(v =>
    String(v.id) === term ||
    String(v.title || "").toLowerCase().includes(term)
  );

  await sendVideoList(chatId, userId, env, results);
}

async function searchPhotos(chatId, userId, keyword, env) {
  const term = keyword.toLowerCase().trim();
  const photos = await getPhotos(env);

  const results = photos.filter(p =>
    String(p.id) === term ||
    String(p.title || "").toLowerCase().includes(term)
  );

  await sendPhotoList(chatId, userId, env, results);
}

// ==============================
// HISTORY AND BALANCE
// ==============================

async function showBalance(chatId, userId, env) {
  const balance = await getBalance(userId, env);

  await telegram("sendMessage", {
    chat_id: chatId,
    text: `💰 SALDO POIN\n\nUser ID: ${userId}\nSaldo: ${balance} poin`
  }, env);
}

async function showHistory(chatId, userId, env) {
  const ids = await getJSON(`evinxxx:orders:${userId}`, env, []);

  if (!ids.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📜 Belum ada riwayat order."
    }, env);
    return;
  }

  let output = "📜 RIWAYAT ORDER\n\n";

  for (const id of ids.slice(0, 20)) {
    const order = await getJSON(`evinxxx:order:${id}`, env, null);
    if (!order) continue;

    const status = {
      pending: "⏳ Menunggu",
      approved: "✅ Disetujui",
      rejected: "❌ Ditolak"
    }[order.status];

    output +=
      `${order.id}\nRp${order.price.toLocaleString("id-ID")} - ${order.points} poin\n${status}\n\n`;
  }

  await telegram("sendMessage", {
    chat_id: chatId,
    text: output
  }, env);
}

async function showOwned(chatId, userId, env) {
  const purchases = await getPurchases(userId, env);
  const videos = await getVideos(env);
  const photos = await getPhotos(env);
  const ownedVideos = videos.filter(item => purchases.videos.includes(String(item.id)));
  const ownedPhotos = photos.filter(item => purchases.photos.includes(String(item.id)));

  await telegram("sendMessage", {
    chat_id: chatId,
    text:
      "🔓 KONTEN SAYA\n\n" +
      `Video dimiliki: ${ownedVideos.length}\n` +
      `Foto dimiliki: ${ownedPhotos.length}\n\n` +
      "Pilih konten di bawah untuk menonton atau membuka kembali tanpa membayar lagi."
  }, env);

  for (const item of ownedVideos.slice(0, 50)) {
    const caption = `🎬 ${item.title || "Video"}\n🆔 ID: ${item.id}\n✅ Sudah dibeli`;
    const buttons = [[{ text: "▶️ Tonton Video", callback_data: `ownedv:${item.id}` }]];
    if (item.thumbnail) {
      try { await ensureVideoBlurred(item, env); } catch (error) { console.error("OWNED VIDEO PREVIEW BLUR:", error); }
      await telegram("sendPhoto", {
        chat_id: chatId,
        photo: item.thumbnail,
        caption,
        reply_markup: { inline_keyboard: buttons }
      }, env);
    } else {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: caption,
        reply_markup: { inline_keyboard: buttons }
      }, env);
    }
  }

  for (const item of ownedPhotos.slice(0, 50)) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: `🖼️ ${item.title || "Foto"}\n🆔 ID: ${item.id}\n✅ Sudah dibeli`,
      reply_markup: {
        inline_keyboard: [[{ text: "🖼️ Lihat Foto Asli", callback_data: `ownedp:${item.id}` }]]
      }
    }, env);
  }

  if (!ownedVideos.length && !ownedPhotos.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Kamu belum memiliki konten. Silakan buka galeri untuk membeli konten."
    }, env);
  }
}

async function deliverOwnedContent(query, type, id, env) {
  const userId = String(query.from.id);
  const purchases = await getPurchases(userId, env);
  const owned = type === "video" ? purchases.videos : purchases.photos;
  if (!owned.includes(String(id))) {
    await telegram("answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Konten ini belum kamu beli.",
      show_alert: true
    }, env);
    return;
  }
  const items = type === "video" ? await getVideos(env) : await getPhotos(env);
  const item = items.find(entry => String(entry.id) === String(id));
  if (!item) {
    await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Konten tidak ditemukan.", show_alert: true }, env);
    return;
  }
  await deliverContent(query.message.chat.id, type, item, env);
}


// ==============================
// ADMIN ORDER LIST
// ==============================

async function showPendingOrders(chatId, env) {
  const list = await env.VIDEO_KV.list({
    prefix: "evinxxx:order:"
  });

  let count = 0;

  for (const key of list.keys) {
    const order = await getJSON(key.name, env, null);

    if (!order || order.status !== "pending") continue;

    count++;

    await telegram("sendMessage", {
      chat_id: chatId,
      text:
        `🛒 ORDER ${order.id}\n\n` +
        `Nama: ${order.user.name}\n` +
        `Username: ${order.user.username ? "@" + order.user.username : "(tanpa username)"}\n` +
        `User ID: ${order.user.id}\n` +
        `Paket: Rp${order.price.toLocaleString("id-ID")}\n` +
        `Poin: ${order.points}\n` +
        "Status: Menunggu ACC",
      reply_markup: {
        inline_keyboard: [[
          { text: "✅ ACC", callback_data: `acc:${order.id}` },
          { text: "❌ TOLAK", callback_data: `reject:${order.id}` }
        ]]
      }
    }, env);
  }

  if (!count) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📋 Tidak ada order yang menunggu persetujuan."
    }, env);
  }
}

// ==============================
// ADMIN ADD CONTENT
// ==============================

async function addVideoMessage(msg, state, env) {
  const chatId = msg.chat.id;

  const file = msg.video ||
    (msg.document?.mime_type?.startsWith("video/") ? msg.document : null);

  if (!file) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "❌ Kirim video terlebih dahulu."
    }, env);
    return;
  }

  const id = String(Date.now()).slice(-8);

  await setState(chatId, {
    action: "add_video_cover",
    id,
    title: msg.caption || "Video EVINXXX",
    file_id: file.file_id
  }, env);

  await telegram("sendMessage", {
    chat_id: chatId,
    text: "✅ Video diterima. Sekarang kirim foto thumbnail."
  }, env);
}

async function addPhotoMessage(msg, env) {
  const chatId = msg.chat.id;

  if (!msg.photo) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "❌ Kirim foto asli terlebih dahulu."
    }, env);
    return;
  }

  try {
    const originalFileId = msg.photo[msg.photo.length - 1].file_id;
    const blurredFileId = await createBlurredPreview(originalFileId, env);
    const photos = await getPhotos(env);

    const id = String(Date.now()).slice(-8);
    photos.unshift({
      id,
      title: msg.caption || "Foto EVINXXX",
      file_id: originalFileId,
      preview_file_id: blurredFileId,
      preview_blurred: true,
      date: new Date().toISOString()
    });

    await putJSON(PHOTO_KEY, photos, env);
    await clearState(chatId, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ Foto premium berhasil ditambahkan.\nID: ${id}\nPreview otomatis diburamkan. Foto asli tetap tersimpan untuk pembeli.`
    }, env);
  } catch (error) {
    console.error("AUTO BLUR PHOTO ERROR:", error);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "❌ Gagal membuat preview blur. Foto belum dimasukkan ke katalog. Periksa dukungan Image Resizing Cloudflare dan coba lagi."
    }, env);
  }
}

// ==============================
// MAIN MESSAGE HANDLER
// ==============================

async function handleMessage(msg, env) {
  const chatId = msg.chat.id;
  const userId = String(msg.from.id);
  const admin = isAdmin(userId);
  const textValue = (msg.text || "").trim();
  const state = await getState(chatId, env);

  if (textValue === "/start") {
    await clearState(chatId, env);
    await showMenu(chatId, userId, env);
    return;
  }

  if (textValue === "/cancel") {
    await clearState(chatId, env);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "❌ Proses dibatalkan."
    }, env);
    return;
  }

  // ADMIN: PHOTO PREVIEW UPLOAD
  if (state?.action === "add_photo_preview") {
    if (!admin) return;

    if (!msg.photo) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Kirim foto preview."
      }, env);
      return;
    }

    try {
      const photos = await getPhotos(env);
      const previewFileId = await createBlurredPreview(
        msg.photo[msg.photo.length - 1].file_id, env
      );

      photos.unshift({
        id: String(Date.now()).slice(-8),
        title: state.title,
        file_id: state.file_id,
        preview_file_id: previewFileId,
        preview_blurred: true,
        date: new Date().toISOString()
      });

      await putJSON(PHOTO_KEY, photos, env);
      await clearState(chatId, env);

      await telegram("sendMessage", {
        chat_id: chatId,
        text: "✅ Foto premium berhasil ditambahkan. Preview otomatis diburamkan."
      }, env);
    } catch (error) {
      console.error("AUTO BLUR PHOTO ERROR:", error);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Gagal membuat preview blur. Foto belum dimasukkan ke katalog."
      }, env);
    }
    return;
  }

  // ADMIN: VIDEO COVER
  if (state?.action === "add_video_cover") {
    if (!admin) return;

    if (!msg.photo) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Kirim foto thumbnail."
      }, env);
      return;
    }

    try {
      const videos = await getVideos(env);
      const originalThumbnail = msg.photo[msg.photo.length - 1].file_id;
      const blurredThumbnail = await createBlurredPreview(originalThumbnail, env);

      videos.unshift({
        id: state.id,
        title: state.title,
        file_id: state.file_id,
        thumbnail_source_file_id: originalThumbnail,
        thumbnail: blurredThumbnail,
        thumbnail_blurred: true,
        date: new Date().toISOString()
      });

      await putJSON(VIDEO_KEY, videos, env);
      await clearState(chatId, env);

      await telegram("sendMessage", {
        chat_id: chatId,
        text: `✅ Video ditambahkan.\nID: ${state.id}\nThumbnail otomatis diburamkan.`
      }, env);
    } catch (error) {
      console.error("AUTO BLUR THUMBNAIL ERROR:", error);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Gagal membuat thumbnail blur. Video belum dimasukkan ke katalog."
      }, env);
    }
    return;
  }

  // ADMIN: ADD VIDEO
  if (state?.action === "add_video" && admin) {
    await addVideoMessage(msg, state, env);
    return;
  }

  // ADMIN: ADD PHOTO
  if (state?.action === "add_photo" && admin) {
    await addPhotoMessage(msg, env);
    return;
  }

  // ADMIN: ADD THUMBNAIL TO OLD VIDEO
  if (state?.action === "thumbnail_id" && admin) {
    const id = textValue.replace(/\D/g, "");
    const videos = await getVideos(env);
    const video = videos.find(v => String(v.id) === id);

    if (!video) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Video tidak ditemukan."
      }, env);
      return;
    }

    await setState(chatId, {
      action: "thumbnail_photo",
      video_id: id
    }, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📸 Kirim thumbnail untuk video tersebut."
    }, env);
    return;
  }

  if (state?.action === "thumbnail_photo" && admin) {
    if (!msg.photo) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Kirim foto thumbnail."
      }, env);
      return;
    }

    const videos = await getVideos(env);
    const video = videos.find(v => String(v.id) === state.video_id);

    if (!video) {
      await clearState(chatId, env);
      return;
    }

    try {
      const originalThumbnail = msg.photo[msg.photo.length - 1].file_id;
      const blurredThumbnail = await createBlurredPreview(originalThumbnail, env);
      video.thumbnail_source_file_id = originalThumbnail;
      video.thumbnail = blurredThumbnail;
      video.thumbnail_blurred = true;

      await putJSON(VIDEO_KEY, videos, env);
      await clearState(chatId, env);

      await telegram("sendMessage", {
        chat_id: chatId,
        text: "✅ Thumbnail berhasil dipasang dan otomatis diburamkan."
      }, env);
    } catch (error) {
      console.error("AUTO BLUR THUMBNAIL ERROR:", error);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Gagal membuat thumbnail blur. Thumbnail lama tidak diubah."
      }, env);
    }
    return;
  }

  // ADMIN: EDIT TITLES
  if (
    ["edit_video_id", "edit_photo_id"].includes(state?.action) &&
    admin
  ) {
    const id = textValue.replace(/\D/g, "");
    const isVideo = state.action === "edit_video_id";
    const items = isVideo ? await getVideos(env) : await getPhotos(env);
    const item = items.find(v => String(v.id) === id);

    if (!item) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ ID tidak ditemukan."
      }, env);
      return;
    }

    await setState(chatId, {
      action: isVideo ? "edit_video_title" : "edit_photo_title",
      item_id: id
    }, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `Judul sekarang: ${item.title}\n\nKirim judul baru:`
    }, env);
    return;
  }

  if (
    ["edit_video_title", "edit_photo_title"].includes(state?.action) &&
    admin
  ) {
    if (!textValue || textValue.length > 200) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Judul harus 1-200 karakter."
      }, env);
      return;
    }

    const isVideo = state.action === "edit_video_title";
    const items = isVideo ? await getVideos(env) : await getPhotos(env);
    const item = items.find(v => String(v.id) === String(state.item_id));

    if (!item) {
      await clearState(chatId, env);
      return;
    }

    item.title = textValue;
    await putJSON(isVideo ? VIDEO_KEY : PHOTO_KEY, items, env);
    await clearState(chatId, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ Judul berhasil diubah.\nID: ${item.id}\nJudul: ${item.title}`
    }, env);
    return;
  }

  // ADMIN: DELETE CONTENT
  if (["delete_video", "delete_photo"].includes(state?.action) && admin) {
    const id = textValue.replace(/\D/g, "");
    const isVideo = state.action === "delete_video";
    const items = isVideo ? await getVideos(env) : await getPhotos(env);
    const updated = items.filter(v => String(v.id) !== id);

    if (updated.length === items.length) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ ID tidak ditemukan."
      }, env);
      return;
    }

    await putJSON(isVideo ? VIDEO_KEY : PHOTO_KEY, updated, env);
    await clearState(chatId, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "✅ Konten berhasil dihapus."
    }, env);
    return;
  }

  // ADMIN: SET CONTENT PRICE
  if (state?.action === "set_video_price" || state?.action === "set_photo_price") {
    if (!admin) return;
    const amount = Number(textValue);
    if (!Number.isInteger(amount) || amount < 1 || amount > 100000) {
      await telegram("sendMessage", { chat_id: chatId, text: "❌ Masukkan harga berupa angka bulat 1-100000 poin." }, env);
      return;
    }
    const type = state.action === "set_video_price" ? "video" : "photo";
    const prices = await setContentPrice(type, amount, env);
    await clearState(chatId, env);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ Harga ${type === "video" ? "video" : "foto"} berhasil diubah menjadi ${amount} poin.\n\nHarga saat ini:\n🎬 Video: ${prices.video} poin\n🖼️ Foto: ${prices.photo} poin`
    }, env);
    return;
  }

  // ADMIN: CHECK BALANCE
  if (state?.action === "check_balance" && admin) {
    const id = textValue.replace(/\D/g, "");
    const balance = await getBalance(id, env);

    await clearState(chatId, env);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: `👤 User ID: ${id}\n💰 Saldo: ${balance} poin`
    }, env);
    return;
  }

  // ADMIN: MANUAL POINTS
  if (state?.action === "add_points_user" && admin) {
    const id = textValue.replace(/\D/g, "");

    if (!id) return;

    await setState(chatId, {
      action: "add_points_amount",
      target: id
    }, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Masukkan jumlah poin yang ingin ditambahkan."
    }, env);
    return;
  }

  if (state?.action === "add_points_amount" && admin) {
    const amount = Number(textValue);

    if (!Number.isInteger(amount) || amount <= 0 || amount > 100000) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Masukkan angka poin yang valid."
      }, env);
      return;
    }

    const balance = await getBalance(state.target, env);
    await setBalance(state.target, balance + amount, env);
    await clearState(chatId, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ ${amount} poin ditambahkan.\nSaldo baru: ${balance + amount}`
    }, env);

    await telegram("sendMessage", {
      chat_id: state.target,
      text: `🎁 Admin menambahkan ${amount} poin ke akunmu.\nSaldo: ${balance + amount} poin.`
    }, env);
    return;
  }

  // ADMIN: SUBTRACT POINTS
  if (state?.action === "subtract_points_user" && admin) {
    const id = textValue.trim();

    if (!/^\d+$/.test(id)) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Masukkan Telegram User ID berupa angka."
      }, env);
      return;
    }

    await setState(chatId, {
      action: "subtract_points_amount",
      target: id
    }, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `Masukkan jumlah poin yang ingin dikurangi dari member dengan User ID ${id}.`
    }, env);
    return;
  }

  if (state?.action === "subtract_points_amount" && admin) {
    const amount = Number(textValue);

    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "❌ Masukkan jumlah poin bulat antara 1-100000."
      }, env);
      return;
    }

    const currentBalance = await getBalance(state.target, env);

    if (amount > currentBalance) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `❌ Saldo member hanya ${currentBalance} poin.\nTidak bisa mengurangi ${amount} poin.\nSilakan masukkan jumlah yang tidak melebihi saldo, atau kirim /cancel untuk membatalkan.`
      }, env);
      return;
    }

    const newBalance = currentBalance - amount;
    await setBalance(state.target, newBalance, env);
    await clearState(chatId, env);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ ${amount} poin berhasil dikurangi dari member.\nUser ID: ${state.target}\nSaldo sebelumnya: ${currentBalance} poin\nSaldo sekarang: ${newBalance} poin.`
    }, env);

    await telegram("sendMessage", {
      chat_id: state.target,
      text: `⚠️ Admin mengurangi ${amount} poin dari akunmu.\nSaldo sebelumnya: ${currentBalance} poin\nSaldo sekarang: ${newBalance} poin.`
    }, env);
    return;
  }

  // SEARCH
  if (state?.action === "search_video") {
    await clearState(chatId, env);
    await searchVideos(chatId, userId, textValue, env);
    return;
  }

  if (state?.action === "search_photo") {
    await clearState(chatId, env);
    await searchPhotos(chatId, userId, textValue, env);
    return;
  }

  // MENU COMMANDS
  if (textValue === "🎬 Galeri Video") {
    await clearState(chatId, env);
    await sendVideoList(chatId, userId, env);
    return;
  }

  if (textValue === "🖼️ Galeri Foto") {
    await clearState(chatId, env);
    await sendPhotoList(chatId, userId, env);
    return;
  }

  if (textValue === "💰 Saldo Poin") {
    await showBalance(chatId, userId, env);
    return;
  }

  if (textValue === "🛒 Top Up Poin") {
    await showTopupMenu(chatId, env);
    return;
  }

  if (textValue === "📜 Riwayat Order") {
    await showHistory(chatId, userId, env);
    return;
  }

  if (textValue === "🔓 Konten Saya") {
    await showOwned(chatId, userId, env);
    return;
  }

  if (textValue === "🔍 Cari Video") {
    await setState(chatId, { action: "search_video" }, env);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Masukkan judul atau ID video."
    }, env);
    return;
  }

  if (textValue === "🔎 Cari Foto") {
    await setState(chatId, { action: "search_photo" }, env);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Masukkan judul atau ID foto."
    }, env);
    return;
  }

  // ADMIN MENU
  if (admin) {
    const actions = {
      "📥 Tambah Video": "add_video",
      "📸 Tambah Foto": "add_photo",
      "🖼️ Tambah Thumbnail": "thumbnail_id",
      "✏️ Edit Judul Video": "edit_video_id",
      "✏️ Edit Judul Foto": "edit_photo_id",
      "🗑 Hapus Video": "delete_video",
      "🗑 Hapus Foto": "delete_photo",
      "👤 Cek Saldo": "check_balance",
      "➕ Tambah Poin": "add_points_user",
      "➖ Kurangi Poin": "subtract_points_user"
    };

    if (actions[textValue]) {
      await setState(chatId, {
        action: actions[textValue]
      }, env);

      const prompts = {
        add_video: "📥 Kirim video dengan judul di caption.",
        add_photo: "📸 Kirim foto asli untuk konten premium.",
        thumbnail_id: "Masukkan ID video yang ingin diberi thumbnail.",
        edit_video_id: "Masukkan ID video.",
        edit_photo_id: "Masukkan ID foto.",
        delete_video: "Masukkan ID video yang ingin dihapus.",
        delete_photo: "Masukkan ID foto yang ingin dihapus.",
        check_balance: "Masukkan Telegram User ID.",
        add_points_user: "Masukkan Telegram User ID penerima poin.",
        subtract_points_user: "Masukkan Telegram User ID member yang ingin dikurangi poinnya."
      };

      await telegram("sendMessage", {
        chat_id: chatId,
        text: prompts[actions[textValue]]
      }, env);
      return;
    }

    if (textValue === "💲 Harga Konten") {
      const prices = await getContentPrices(env);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `💲 PENGATURAN HARGA KONTEN\n\n🎬 Harga video: ${prices.video} poin\n🖼️ Harga foto: ${prices.photo} poin\n\nPilih harga yang ingin diubah:`,
        reply_markup: { inline_keyboard: [
          [{ text: "✏️ Ubah Harga Video", callback_data: "price_video" }],
          [{ text: "✏️ Ubah Harga Foto", callback_data: "price_photo" }]
        ] }
      }, env);
      return;
    }

    if (textValue === "📋 Order Menunggu") {
      await showPendingOrders(chatId, env);
      return;
    }
  }

  if (textValue && !textValue.startsWith("/")) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Silakan pilih menu yang tersedia."
    }, env);
  }
}

// ==============================
// CALLBACK HANDLER
// ==============================

async function handleCallback(query, env) {
  const data = query.data || "";
  const chatId = query.message.chat.id;

  if (data.startsWith("topup:")) {
    const amount = data.split(":")[1];
    await createTopupOrder(query, amount, env);
    return;
  }

  if (data.startsWith("acc:")) {
    await processOrder(query, data.slice(4), true, env);
    return;
  }

  if (data.startsWith("reject:")) {
    await processOrder(query, data.slice(7), false, env);
    return;
  }

  if (data === "open_topup") {
    await showTopupMenu(chatId, env);
    return;
  }

  if (data === "price_video" || data === "price_photo") {
    if (!isAdmin(query.from.id)) {
      await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Khusus admin.", show_alert: true }, env);
      return;
    }
    const type = data === "price_video" ? "video" : "photo";
    await setState(chatId, { action: type === "video" ? "set_video_price" : "set_photo_price" }, env);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: `Masukkan harga baru untuk ${type === "video" ? "video" : "foto"} dalam poin (angka 1-100000).`
    }, env);
    return;
  }

  if (data.startsWith("ownedv:")) {
    await deliverOwnedContent(query, "video", data.slice(7), env);
    return;
  }

  if (data.startsWith("ownedp:")) {
    await deliverOwnedContent(query, "photo", data.slice(7), env);
    return;
  }

  if (data.startsWith("buyv:")) {
    await unlockContent(query, "video", data.slice(5), env);
    return;
  }

  if (data.startsWith("buyp:")) {
    await unlockContent(query, "photo", data.slice(5), env);
    return;
  }
}

// ==============================
// CLOUDFLARE WORKER
// ==============================

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("EVINXXX PREMIUM BOT AKTIF");
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    try {
      const update = await request.json();

      if (update.message) {
        await handleMessage(update.message, env);
      }

      if (update.callback_query) {
        await telegram("answerCallbackQuery", {
          callback_query_id: update.callback_query.id
        }, env);

        await handleCallback(update.callback_query, env);
      }

      return new Response("OK");
    } catch (error) {
      console.error("WORKER ERROR:", error);
      return new Response("OK");
    }
  }
};