
const KEY = {
  photos: "sarah:photos",
  videos: "sarah:videos",
  settings: "sarah:settings",
  orders: "sarah:orders:",
  order: "sarah:order:",
  balance: "sarah:balance:",
  owned: "sarah:owned:",
  sub: "sarah:subscription:",
  state: "sarah:state:",
  seen: "sarah:seen:"
};

const DEFAULTS = {
  photoPrice: 3,
  videoPrice: 5,
  weeklyPrice: 50,
  monthlyPrice: 150,
  topups: [
    { amount: 5000, points: 10 },
    { amount: 10000, points: 20 },
    { amount: 20000, points: 45 },
    { amount: 50000, points: 120 },
    { amount: 100000, points: 250 }
  ],
  blur: 70
};

const ADMIN_CONTACT = "SARAH_PRIVATE_VIP";

async function api(method, data, env) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data)
  });
  const j = await r.json();
  if (!j.ok) console.error("Telegram API", method, j);
  return j;
}

const admin = (id, env) => String(id) === String(env.ADMIN_ID);
const uid = u => String(u.id);
const userName = u => [u.first_name, u.last_name].filter(Boolean).join(" ") || "Pengguna";
const id8 = () => String(Date.now()).slice(-8);

async function get(key, env, fallback) {
  const raw = await env.SARAH_KV.get(key);
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

async function put(key, value, env) {
  await env.SARAH_KV.put(key, JSON.stringify(value));
}

async function settings(env) {
  return { ...DEFAULTS, ...(await get(KEY.settings, env, {})) };
}

async function photos(env) {
  return await get(KEY.photos, env, []);
}

async function videos(env) {
  return await get(KEY.videos, env, []);
}

async function balance(id, env) {
  return Number(await env.SARAH_KV.get(KEY.balance + id) || 0);
}

async function setBalance(id, n, env) {
  await env.SARAH_KV.put(KEY.balance + id, String(Math.max(0, Math.floor(n))));
}

async function owned(id, env) {
  return await get(KEY.owned + id, env, { photos: [], videos: [] });
}

async function subscription(id, env) {
  const s = await get(KEY.sub + id, env, null);
  if (!s) return null;
  if (Number(s.expiresAt) <= Date.now()) return null;
  return s;
}

async function state(chat, env) {
  return await get(KEY.state + chat, env, null);
}

async function setState(chat, s, env) {
  await put(KEY.state + chat, s, env);
}

async function clearState(chat, env) {
  await env.SARAH_KV.delete(KEY.state + chat);
}

function menu(isAdmin) {
  const keyboard = [
    [{ text: "🎬 Galeri Video" }, { text: "🖼️ Galeri Foto" }],
    [{ text: "💎 Paket Akses" }, { text: "💰 Saldo Poin" }],
    [{ text: "🛒 Top Up Poin" }, { text: "🔓 Konten Saya" }],
    [{ text: "📜 Riwayat Order" }],
    [{ text: "🚀 START / MENU" }]
  ];

  if (isAdmin) {
    keyboard.push([{ text: "📥 Tambah Video" }, { text: "📸 Tambah Foto" }]);
    keyboard.push([{ text: "💲 Atur Harga" }, { text: "🧾 Atur Top Up" }]);
    keyboard.push([{ text: "📋 Order Menunggu" }]);
    keyboard.push([{ text: "➕ Tambah Poin" }, { text: "➖ Kurangi Poin" }]);
    keyboard.push([{ text: "👤 Cek Saldo" }]);
    keyboard.push([{ text: "✏️ Edit Judul" }, { text: "🖼️ Edit Thumbnail Video" }]);
    keyboard.push([{ text: "🗑 Hapus Konten" }]);
  }

  return { keyboard, resize_keyboard: true };
}

async function say(chat, text, env, extra = {}) {
  return api("sendMessage", { chat_id: chat, text, ...extra }, env);
}

async function showMenu(chat, from, env) {
  await say(chat, "🌸 SARAH PREMIUM\n\nSelamat datang! Pilih menu di bawah.", env, {
    reply_markup: menu(admin(from.id, env))
  });
}

async function showWelcome(chat, from, env) {
  const name = userName(from);
  await say(
    chat,
    `🌸 SELAMAT DATANG DI SARAH, ${name}!\n\nTekan tombol di bawah untuk mulai dan menampilkan semua menu bot.`,
    env,
    {
      reply_markup: {
        inline_keyboard: [[
          { text: "🚀 MULAI SEKARANG", callback_data: "startmenu" }
        ]]
      }
    }
  );
}

async function sendBlurredPhoto(chat, fileId, caption, buttons, env) {
  const s = await settings(env);
  const meta = await api("getFile", { file_id: fileId }, env);

  if (!meta.ok || !meta.result?.file_path) {
    throw new Error("Tidak bisa membaca file gambar");
  }

  const url = `https://api.telegram.org/file/bot${env.BOT_TOKEN}/${meta.result.file_path}`;

  const transformed = await fetch(url, {
    cf: {
      image: {
        blur: s.blur,
        width: 900,
        fit: "scale-down",
        format: "jpeg",
        quality: 68
      }
    }
  });

  if (!transformed.ok) {
    throw new Error(`Transformasi blur gagal (${transformed.status})`);
  }

  const blob = await transformed.blob();
  const form = new FormData();

  form.append("chat_id", String(chat));
  form.append("photo", blob, "sarah-preview.jpg");

  if (caption) form.append("caption", caption);
  if (buttons) form.append("reply_markup", JSON.stringify(buttons));

  const sent = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendPhoto`, {
    method: "POST",
    body: form
  });

  const result = await sent.json();

  if (!result.ok) {
    throw new Error(result.description || "Gagal mengirim preview blur");
  }

  return result;
}

async function deliver(chat, type, item, env) {
  if (type === "video") {
    return api("sendVideo", {
      chat_id: chat,
      video: item.file_id,
      caption: `🎬 ${item.title}\nID: ${item.id}`
    }, env);
  }

  return api("sendPhoto", {
    chat_id: chat,
    photo: item.file_id,
    caption: `🖼️ ${item.title}\nID: ${item.id}`
  }, env);
}

async function hasAccess(userId, type, id, env) {
  const own = await owned(userId, env);

  if ((type === "video" ? own.videos : own.photos).includes(String(id))) {
    return true;
  }

  return !!(await subscription(userId, env));
}

async function addOwned(userId, type, id, env) {
  const own = await owned(userId, env);
  const list = type === "video" ? own.videos : own.photos;

  if (!list.includes(String(id))) list.push(String(id));

  await put(KEY.owned + userId, own, env);
}

async function gallery(chat, userId, type, env, results = null) {
  const list = results || (type === "video" ? await videos(env) : await photos(env));

  if (!list.length) {
    return say(chat, type === "video" ? "Belum ada video." : "Belum ada foto.", env);
  }

  const own = await owned(userId, env);
  const sub = await subscription(userId, env);
  const s = await settings(env);

  await say(
    chat,
    `${type === "video" ? "🎬 GALERI VIDEO" : "🖼️ GALERI FOTO"}\nPreview buram. Buka konten dengan poin atau Paket Akses.`,
    env
  );

  for (const item of list.slice(0, 25)) {
    const isOwned = (type === "video" ? own.videos : own.photos).includes(String(item.id));
    const unlockedBySub = !!sub;
    const price = type === "video" ? s.videoPrice : s.photoPrice;

    const label = isOwned
      ? "Sudah dimiliki"
      : unlockedBySub
        ? "Akses paket aktif"
        : `${price} poin`;

    const caption = `${type === "video" ? "🎬" : "🖼️"} ${item.title || "Tanpa judul"}\nID: ${item.id}\n${label}`;

    const buttons = {
      inline_keyboard: [
        [{
          text: isOwned || unlockedBySub ? "🔓 Buka" : `🔓 Beli ${price} poin`,
          callback_data: `open:${type}:${item.id}`
        }],
        ...(!isOwned && !unlockedBySub ? [[{
          text: "💎 Pilihan Paket Akses",
          callback_data: "plans"
        }]] : [])
      ]
    };

    const previewId = type === "video" ? item.thumbnail : item.preview_file_id;

    if (previewId) {
      try {
        await sendBlurredPhoto(chat, previewId, caption, buttons, env);
      } catch (e) {
        console.error("Blur preview error", e);
        await say(
          chat,
          caption + "\n⚠️ Preview buram belum tersedia. File asli disembunyikan.",
          env,
          { reply_markup: buttons }
        );
      }
    } else {
      await say(chat, caption + "\n🖼️ Preview belum tersedia.", env, {
        reply_markup: buttons
      });
    }
  }
}

async function openContent(q, type, id, env) {
  const userId = uid(q.from);
  const list = type === "video" ? await videos(env) : await photos(env);
  const item = list.find(x => String(x.id) === String(id));

  if (!item) return say(q.message.chat.id, "Konten tidak ditemukan.", env);

  if (await hasAccess(userId, type, id, env)) {
    return deliver(q.message.chat.id, type, item, env);
  }

  const s = await settings(env);
  const cost = type === "video" ? s.videoPrice : s.photoPrice;
  const bal = await balance(userId, env);

  if (bal < cost) {
    await say(q.message.chat.id,
      `Poin tidak cukup.\nHarga konten: ${cost} poin\nSaldo kamu: ${bal} poin.\n\nKamu akan langsung diarahkan ke menu Top Up Poin.`,
      env
    );
    return topupMenu(q.message.chat.id, env);
  }

  await setBalance(userId, bal - cost, env);
  await addOwned(userId, type, id, env);
  await deliver(q.message.chat.id, type, item, env);
  await say(q.message.chat.id, `Pembelian berhasil. ${cost} poin digunakan. Sisa saldo: ${bal - cost}.`, env);
}

async function plans(chat, env) {
  const s = await settings(env);

  await say(chat,
    `💎 PAKET AKSES SARAH\n\n` +
    `Mingguan — 7 hari: ${s.weeklyPrice} poin\n` +
    `Bulanan — 30 hari: ${s.monthlyPrice} poin\n\n` +
    `Selama aktif, semua foto dan video di katalog dapat dibuka, termasuk konten yang ditambahkan admin setelah paket dibeli.\n` +
    `Setelah masa aktif habis, akses paket berhenti otomatis. Konten yang pernah dibeli satuan tetap dimiliki.`,
    env,
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: `📅 Beli Mingguan (${s.weeklyPrice} poin)`, callback_data: "sub:weekly" }],
          [{ text: `🗓️ Beli Bulanan (${s.monthlyPrice} poin)`, callback_data: "sub:monthly" }]
        ]
      }
    }
  );
}

async function buySubscription(q, period, env) {
  const userId = uid(q.from);
  const s = await settings(env);
  const cost = period === "weekly" ? s.weeklyPrice : s.monthlyPrice;
  const bal = await balance(userId, env);

  if (bal < cost) {
    await say(q.message.chat.id,
      `Poin tidak cukup.\nHarga paket: ${cost} poin\nSaldo kamu: ${bal} poin.\n\nKamu akan langsung diarahkan ke menu Top Up Poin.`,
      env
    );
    return topupMenu(q.message.chat.id, env);
  }

  const current = await subscription(userId, env);
  const base = current ? Math.max(Date.now(), Number(current.expiresAt)) : Date.now();
  const duration = period === "weekly" ? 7 : 30;
  const expiresAt = base + duration * 24 * 60 * 60 * 1000;

  await setBalance(userId, bal - cost, env);
  await put(KEY.sub + userId, {
    period,
    startedAt: current?.startedAt || Date.now(),
    expiresAt
  }, env);

  await say(q.message.chat.id,
    `✅ Paket ${period === "weekly" ? "mingguan" : "bulanan"} aktif!\n` +
    `Berlaku sampai: ${new Date(expiresAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB\n` +
    `Poin terpakai: ${cost}\nSisa saldo: ${bal - cost} poin.`,
    env
  );
}

async function topupMenu(chat, env) {
  const s = await settings(env);
  const rows = s.topups.map(p => [
    { text: `Rp${p.amount.toLocaleString("id-ID")} — ${p.points} poin`, callback_data: `topup:${p.amount}` }
  ]);

  await say(chat, "🛒 PILIH PAKET TOP UP\nPilih paket, lalu hubungi admin dan kirim bukti pembayaran.", env, {
    reply_markup: { inline_keyboard: rows }
  });
}

async function createOrder(q, amount, env) {
  const s = await settings(env);
  const pack = s.topups.find(x => String(x.amount) === String(amount));
  if (!pack) return;

  const id = "SRH" + Date.now();
  const order = {
    id,
    userId: uid(q.from),
    name: userName(q.from),
    username: q.from.username || "",
    amount: pack.amount,
    points: pack.points,
    status: "pending",
    createdAt: Date.now()
  };

  await put(KEY.order + id, order, env);

  const history = await get(KEY.orders + order.userId, env, []);
  history.unshift(id);
  await put(KEY.orders + order.userId, history, env);

  await say(q.message.chat.id,
    `Order ${id} dibuat.\nNominal: Rp${pack.amount.toLocaleString("id-ID")}\nPoin: ${pack.points}\n\nHubungi admin @${ADMIN_CONTACT} dan kirim bukti pembayaran.`,
    env
  );

  await say(env.ADMIN_ID,
    `🛒 ORDER TOP UP\n${id}\nNama: ${order.name}\nUsername: @${order.username || "-"}\nUser ID: ${order.userId}\nNominal: Rp${pack.amount}\nPoin: ${pack.points}`,
    env,
    {
      reply_markup: {
        inline_keyboard: [[
          { text: "✅ ACC", callback_data: `acc:${id}` },
          { text: "❌ TOLAK", callback_data: `reject:${id}` }
        ]]
      }
    }
  );
}

async function processOrder(q, id, approve, env) {
  if (!admin(q.from.id, env)) return;

  const o = await get(KEY.order + id, env, null);

  if (!o || o.status !== "pending") {
    return api("answerCallbackQuery", {
      callback_query_id: q.id,
      text: "Order tidak ada atau sudah diproses.",
      show_alert: true
    }, env);
  }

  o.status = approve ? "approved" : "rejected";
  o.processedAt = Date.now();

  await put(KEY.order + id, o, env);

  if (approve) {
    await setBalance(o.userId, (await balance(o.userId, env)) + o.points, env);
  }

  await api("editMessageReplyMarkup", {
    chat_id: q.message.chat.id,
    message_id: q.message.message_id,
    reply_markup: { inline_keyboard: [] }
  }, env);

  await say(o.userId,
    approve
      ? `✅ Top up disetujui. ${o.points} poin masuk. Saldo: ${await balance(o.userId, env)} poin.`
      : `❌ Order ${id} ditolak. Hubungi admin jika perlu.`,
    env
  );

  await say(q.message.chat.id, `${approve ? "Order disetujui." : "Order ditolak."} ${id}`, env);
}

async function showOwned(chat, userId, env) {
  const own = await owned(userId, env);
  const sub = await subscription(userId, env);

  let out = "🔓 KONTEN SAYA\n\n";
  out += `Foto dibeli: ${own.photos.length}\nVideo dibeli: ${own.videos.length}\n`;

  if (sub) {
    out += `\n💎 Paket ${sub.period} aktif sampai ${new Date(sub.expiresAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB. Selama aktif, seluruh katalog juga dapat dibuka.`;
  } else {
    out += "\nPaket akses: tidak aktif.";
  }

  await say(chat, out, env);

  for (const id of own.videos.slice(0, 20)) {
    const item = (await videos(env)).find(x => String(x.id) === id);
    if (item) {
      await say(chat, `🎬 ${item.title}\nID: ${id}`, env, {
        reply_markup: {
          inline_keyboard: [[{ text: "▶️ Putar lagi", callback_data: `open:video:${id}` }]]
        }
      });
    }
  }

  for (const id of own.photos.slice(0, 20)) {
    const item = (await photos(env)).find(x => String(x.id) === id);
    if (item) {
      await say(chat, `🖼️ ${item.title}\nID: ${id}`, env, {
        reply_markup: {
          inline_keyboard: [[{ text: "🖼️ Buka lagi", callback_data: `open:photo:${id}` }]]
        }
      });
    }
  }
}

async function showOrders(chat, userId, env) {
  const ids = await get(KEY.orders + userId, env, []);

  if (!ids.length) return say(chat, "Belum ada riwayat order.", env);

  let out = "📜 RIWAYAT ORDER\n\n";

  for (const id of ids.slice(0, 20)) {
    const o = await get(KEY.order + id, env, null);
    if (o) {
      out += `${id} — Rp${o.amount.toLocaleString("id-ID")} / ${o.points} poin — ${o.status}\n`;
    }
  }

  await say(chat, out, env);
}

async function handleAdminState(msg, st, env) {
  const chat = msg.chat.id;
  const txt = (msg.text || "").trim();

  if (st.action === "add_photo") {
    if (!msg.photo?.length) return say(chat, "Kirim foto sebagai photo Telegram.", env);

    await setState(chat, {
      action: "photo_title",
      file_id: msg.photo.at(-1).file_id
    }, env);

    return say(chat, "Kirim judul foto.", env);
  }

  if (st.action === "photo_title") {
    const list = await photos(env);

    list.unshift({
      id: id8(),
      title: txt || "Foto SARAH",
      file_id: st.file_id,
      preview_file_id: st.file_id,
      createdAt: Date.now()
    });

    await put(KEY.photos, list, env);
    await clearState(chat, env);

    return say(chat, "✅ Foto ditambahkan. Preview galeri akan dibuat blur otomatis.", env);
  }

  if (st.action === "add_video") {
    const f = msg.video || (msg.document?.mime_type?.startsWith("video/") ? msg.document : null);

    if (!f) return say(chat, "Kirim video.", env);

    await setState(chat, {
      action: "video_cover",
      file_id: f.file_id,
      title: msg.caption || "Video SARAH",
      id: id8()
    }, env);

    return say(chat, "Video diterima. Sekarang kirim foto thumbnail (thumbnail akan diburamkan di galeri).", env);
  }

  if (st.action === "video_cover") {
    if (!msg.photo?.length) return say(chat, "Kirim foto thumbnail.", env);

    const list = await videos(env);

    list.unshift({
      id: st.id,
      title: st.title,
      file_id: st.file_id,
      thumbnail: msg.photo.at(-1).file_id,
      createdAt: Date.now()
    });

    await put(KEY.videos, list, env);
    await clearState(chat, env);

    return say(chat, `✅ Video ditambahkan. ID: ${st.id}`, env);
  }

  if (st.action === "set_topup_package") {
    const parts = txt.split(/\s+/);
    const amount = Number(parts[0]);
    const points = Number(parts[1]);

    if (!Number.isInteger(amount) || amount < 1000 || amount > 100000000 ||
        !Number.isInteger(points) || points < 1 || points > 1000000) {
      return say(chat, "Format salah. Kirim: NOMINAL POIN\nContoh: 5000 10", env);
    }

    const s = await settings(env);
    const index = Number(st.index);

    if (!Number.isInteger(index) || index < 0 || index > 4) {
      return say(chat, "Paket tidak valid.", env);
    }

    s.topups[index] = { amount, points };
    await put(KEY.settings, s, env);
    await clearState(chat, env);

    return say(chat, `✅ Paket top up ${index + 1} disimpan: Rp${amount.toLocaleString("id-ID")} = ${points} poin.`, env);
  }

  if (
    st.action === "set_price_photo" ||
    st.action === "set_price_video" ||
    st.action === "set_price_weekly" ||
    st.action === "set_price_monthly"
  ) {
    const n = Number(txt);

    if (!Number.isInteger(n) || n < 1 || n > 1000000) {
      return say(chat, "Masukkan angka poin bulat 1–1.000.000.", env);
    }

    const s = await settings(env);

    const prop = {
      set_price_photo: "photoPrice",
      set_price_video: "videoPrice",
      set_price_weekly: "weeklyPrice",
      set_price_monthly: "monthlyPrice"
    }[st.action];

    s[prop] = n;
    await put(KEY.settings, s, env);
    await clearState(chat, env);

    return say(chat, `✅ Harga berhasil disimpan: ${n} poin.`, env);
  }

  if (st.action === "add_points_user") {
    if (!/^\d+$/.test(txt)) {
      return say(chat, "Masukkan Telegram User ID berupa angka.", env);
    }

    await setState(chat, {
      action: "add_points_amount",
      target: txt
    }, env);

    return say(chat, "Masukkan jumlah poin yang ingin ditambahkan.", env);
  }

  if (st.action === "add_points_amount") {
    const n = Number(txt);

    if (!Number.isInteger(n) || n < 1) {
      return say(chat, "Masukkan jumlah poin positif.", env);
    }

    const b = await balance(st.target, env);
    await setBalance(st.target, b + n, env);
    await clearState(chat, env);

    return say(chat, `✅ ${n} poin ditambahkan. Saldo baru ${b + n}.`, env);
  }

  if (st.action === "subtract_points_user") {
    if (!/^\d+$/.test(txt)) {
      return say(chat, "Masukkan Telegram User ID berupa angka.", env);
    }

    await setState(chat, {
      action: "subtract_points_amount",
      target: txt
    }, env);

    return say(chat, "Masukkan jumlah poin yang ingin dikurangi.", env);
  }

  if (st.action === "subtract_points_amount") {
    const n = Number(txt);

    if (!Number.isSafeInteger(n) || n < 1) {
      return say(chat, "Masukkan jumlah poin positif berupa angka bulat.", env);
    }

    const current = await balance(st.target, env);

    if (n > current) {
      return say(
        chat,
        `Saldo member hanya ${current} poin. Tidak bisa mengurangi ${n} poin.\nMasukkan jumlah yang tidak melebihi saldo, atau kirim /cancel untuk membatalkan.`,
        env
      );
    }

    const remaining = current - n;
    await setBalance(st.target, remaining, env);
    await clearState(chat, env);

    return say(
      chat,
      `✅ ${n} poin berhasil dikurangi dari member ${st.target}.\nSaldo sebelumnya: ${current} poin\nSaldo sekarang: ${remaining} poin.`,
      env
    );
  }

  if (st.action === "check_balance") {
    if (!/^\d+$/.test(txt)) {
      return say(chat, "Masukkan User ID berupa angka.", env);
    }

    await clearState(chat, env);
    return say(chat, `Saldo ${txt}: ${await balance(txt, env)} poin.`, env);
  }

  if (st.action === "delete_content") {
    const parts = txt.split(/\s+/).filter(Boolean);
    let type = null;
    let id = null;

    if (parts.length === 1) {
      id = parts[0];
    } else if (parts.length === 2 && ["foto", "video"].includes(parts[0].toLowerCase())) {
      type = parts[0].toLowerCase();
      id = parts[1];
    } else {
      return say(chat, "Format: cukup kirim ID saja, atau foto ID / video ID.", env);
    }

    if (!/^\d+$/.test(id)) {
      return say(chat, "ID harus berupa angka. Kirim ID konten saja, atau foto ID / video ID.", env);
    }

    const photoList = await photos(env);
    const videoList = await videos(env);
    const photoExists = photoList.some(x => String(x.id) === id);
    const videoExists = videoList.some(x => String(x.id) === id);

    if (!type && photoExists && videoExists) {
      return say(chat, "ID ditemukan di foto dan video. Sebutkan jenisnya: foto ID atau video ID.", env);
    }

    if (type === "foto" || (!type && photoExists)) {
      if (!photoExists) return say(chat, "ID foto tidak ditemukan. Periksa kembali ID-nya.", env);
      await put(KEY.photos, photoList.filter(x => String(x.id) !== id), env);
    } else if (type === "video" || (!type && videoExists)) {
      if (!videoExists) return say(chat, "ID video tidak ditemukan. Periksa kembali ID-nya.", env);
      await put(KEY.videos, videoList.filter(x => String(x.id) !== id), env);
    } else {
      return say(chat, "Konten dengan ID tersebut tidak ditemukan di galeri foto maupun video.", env);
    }

    await clearState(chat, env);
    return say(chat, `✅ Konten ${type || (photoExists ? "foto" : "video")} dengan ID ${id} berhasil dihapus dari katalog. Catatan kepemilikan pembeli lama tetap tersimpan.`, env);
  }

  // EDIT JUDUL: ID diproses terpisah dari judul baru.
  if (st.action === "edit_title") {
    const parts = txt.split(/\s+/).filter(Boolean);
    let type = null;
    let id = null;

    if (parts.length === 1) {
      id = parts[0];
    } else if (parts.length === 2 && ["foto", "video"].includes(parts[0].toLowerCase())) {
      type = parts[0].toLowerCase();
      id = parts[1];
    } else {
      return say(chat, "Kirim ID saja, atau format foto ID / video ID.", env);
    }

    if (!/^\d+$/.test(id)) {
      return say(chat, "ID harus berupa angka. Kirim ID saja, atau foto ID / video ID.", env);
    }

    const photoList = await photos(env);
    const videoList = await videos(env);
    const photoItem = photoList.find(x => String(x.id) === id);
    const videoItem = videoList.find(x => String(x.id) === id);

    if (!type && photoItem && videoItem) {
      return say(chat, "ID ditemukan di foto dan video. Sebutkan jenisnya: foto ID atau video ID.", env);
    }

    const resolvedType = type || (photoItem ? "foto" : videoItem ? "video" : null);
    const item = resolvedType === "foto" ? photoItem : resolvedType === "video" ? videoItem : null;

    if (!item) {
      return say(chat, `❌ ID ${id} tidak ditemukan di galeri ${type || "foto maupun video"}. Periksa ID lalu coba lagi.`, env);
    }

    await setState(chat, {
      action: "edit_title_value",
      type: resolvedType,
      item_id: id
    }, env);

    return say(chat, `✅ Konten ${resolvedType} ditemukan.\nJudul sekarang: ${item.title || "Tanpa judul"}\n\nSekarang kirim judul baru.`, env);
  }

  if (st.action === "edit_title_value") {
    if (!txt) return say(chat, "Judul tidak boleh kosong. Kirim judul baru.", env);
    if (txt.length > 200) return say(chat, "Judul maksimal 200 karakter. Kirim judul yang lebih pendek.", env);

    const key = st.type === "foto" ? KEY.photos : KEY.videos;
    const list = await get(key, env, []);
    const item = list.find(x => String(x.id) === String(st.item_id));

    if (!item) {
      await clearState(chat, env);
      return say(chat, "❌ Konten tidak ditemukan lagi. Silakan mulai ulang Edit Judul.", env);
    }

    item.title = txt;
    await put(key, list, env);
    await clearState(chat, env);

    return say(chat, `✅ Judul ${st.type} berhasil diperbarui.\nID: ${item.id}\nJudul baru: ${item.title}`, env);
  }

  // EDIT THUMBNAIL VIDEO
  if (st.action === "edit_video_thumbnail_id") {
    const id = txt.trim();

    if (!/^\d+$/.test(id)) {
      return say(chat, "ID video harus berupa angka. Kirim ID video saja.", env);
    }

    const list = await videos(env);
    const item = list.find(x => String(x.id) === id);

    if (!item) {
      return say(chat, `❌ Video dengan ID ${id} tidak ditemukan. Periksa ID dan coba lagi.`, env);
    }

    await setState(chat, {
      action: "edit_video_thumbnail_photo",
      item_id: id
    }, env);

    return say(chat, `✅ Video ditemukan: ${item.title || "Tanpa judul"}\nID: ${id}\n\nSekarang kirim foto thumbnail baru. Thumbnail akan tampil buram di galeri.`, env);
  }

  if (st.action === "edit_video_thumbnail_photo") {
    if (!msg.photo?.length) {
      return say(chat, "❌ Kirim gambar sebagai foto Telegram, bukan teks atau file dokumen.", env);
    }

    const list = await videos(env);
    const item = list.find(x => String(x.id) === String(st.item_id));

    if (!item) {
      await clearState(chat, env);
      return say(chat, "❌ Video tidak ditemukan lagi. Silakan mulai ulang Edit Thumbnail Video.", env);
    }

    item.thumbnail = msg.photo[msg.photo.length - 1].file_id;
    item.thumbnailUpdatedAt = Date.now();

    await put(KEY.videos, list, env);
    await clearState(chat, env);

    return say(chat, `✅ Thumbnail video berhasil diganti dan akan diburamkan otomatis di galeri.\nID Video: ${item.id}\nJudul: ${item.title || "Tanpa judul"}`, env);
  }
}

async function handleMessage(msg, env) {
  const chat = msg.chat.id;
  const from = msg.from;
  const userId = uid(from);
  const txt = (msg.text || "").trim();
  const isA = admin(userId, env);
  const st = await state(chat, env);

  if (txt === "/start") {
    await clearState(chat, env);
    const alreadyStarted = await env.SARAH_KV.get(KEY.seen + userId);
    if (alreadyStarted) return showMenu(chat, from, env);
    return showWelcome(chat, from, env);
  }

  if (txt === "/menu" || txt === "🚀 START / MENU") {
    await clearState(chat, env);
    await env.SARAH_KV.put(KEY.seen + userId, "1");
    return showMenu(chat, from, env);
  }

  if (txt === "/cancel") {
    await clearState(chat, env);
    return say(chat, "Proses dibatalkan.", env);
  }

  if (st) {
    if (isA) return handleAdminState(msg, st, env);
    return clearState(chat, env);
  }

  if (txt === "🎬 Galeri Video") return gallery(chat, userId, "video", env);
  if (txt === "🖼️ Galeri Foto") return gallery(chat, userId, "photo", env);
  if (txt === "💎 Paket Akses") return plans(chat, env);
  if (txt === "💰 Saldo Poin") return say(chat, `Saldo kamu: ${await balance(userId, env)} poin.`, env);
  if (txt === "🛒 Top Up Poin") return topupMenu(chat, env);
  if (txt === "🔓 Konten Saya") return showOwned(chat, userId, env);
  if (txt === "📜 Riwayat Order") return showOrders(chat, userId, env);

  if (!isA) return say(chat, "Pilih menu yang tersedia.", env);

  const adminActions = {
    "📥 Tambah Video": ["add_video", "Kirim video dengan judul di caption."],
    "📸 Tambah Foto": ["add_photo", "Kirim foto asli. Bot akan memakai foto tersebut sebagai sumber preview blur."],
    "➕ Tambah Poin": ["add_points_user", "Masukkan Telegram User ID."],
    "➖ Kurangi Poin": ["subtract_points_user", "Masukkan Telegram User ID member yang ingin dikurangi poinnya."],
    "👤 Cek Saldo": ["check_balance", "Masukkan Telegram User ID."],
    "🗑 Hapus Konten": ["delete_content", "Kirim ID saja, atau foto ID / video ID."],
    "✏️ Edit Judul": ["edit_title", "Masukkan ID konten saja. Jika ID ada di foto dan video, gunakan format foto ID atau video ID."],
    "🖼️ Edit Thumbnail Video": ["edit_video_thumbnail_id", "Masukkan ID video yang ingin diganti thumbnail-nya."]
  };

  if (adminActions[txt]) {
    await setState(chat, { action: adminActions[txt][0] }, env);
    return say(chat, adminActions[txt][1], env);
  }

  if (txt === "💲 Atur Harga") {
    const s = await settings(env);

    return say(chat,
      `💲 PENGATURAN HARGA\n\nFoto: ${s.photoPrice} poin\nVideo: ${s.videoPrice} poin\nMingguan (7 hari): ${s.weeklyPrice} poin\nBulanan (30 hari): ${s.monthlyPrice} poin\n\nPilih yang ingin diubah:`,
      env,
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: "Harga Foto", callback_data: "price:photo" },
              { text: "Harga Video", callback_data: "price:video" }
            ],
            [
              { text: "Paket Mingguan", callback_data: "price:weekly" },
              { text: "Paket Bulanan", callback_data: "price:monthly" }
            ]
          ]
        }
      }
    );
  }

  if (txt === "🧾 Atur Top Up") {
    const s = await settings(env);

    const rows = s.topups.slice(0, 5).map((p, i) => [{
      text: `Paket ${i + 1}: Rp${Number(p.amount).toLocaleString("id-ID")} = ${p.points} poin`,
      callback_data: `topuppkg:${i}`
    }]);

    return say(chat, "🧾 ATUR 5 PAKET TOP UP\nPilih paket yang ingin diubah. Kirim nominal dan poin dengan format: 5000 10", env, {
      reply_markup: { inline_keyboard: rows }
    });
  }

  if (txt === "📋 Order Menunggu") {
    const listed = await env.SARAH_KV.list({ prefix: "sarah:order:" });
    let n = 0;

    for (const k of listed.keys) {
      const o = await get(k.name, env, null);

      if (o?.status === "pending") {
        n++;

        await say(chat,
          `Order ${o.id}\nUser: ${o.name} (${o.userId})\nRp${o.amount} — ${o.points} poin`,
          env,
          {
            reply_markup: {
              inline_keyboard: [[
                { text: "ACC", callback_data: `acc:${o.id}` },
                { text: "TOLAK", callback_data: `reject:${o.id}` }
              ]]
            }
          }
        );
      }
    }

    if (!n) return say(chat, "Tidak ada order menunggu.", env);
  }
}

async function handleCallback(q, env) {
  const d = q.data || "";
  const chat = q.message.chat.id;

  if (d === "startmenu") {
    await env.SARAH_KV.put(KEY.seen + uid(q.from), "1");
    await api("editMessageReplyMarkup", {
      chat_id: chat,
      message_id: q.message.message_id,
      reply_markup: { inline_keyboard: [] }
    }, env);
    return showMenu(chat, q.from, env);
  }

  if (d.startsWith("open:")) {
    const [, type, id] = d.split(":");
    return openContent(q, type, id, env);
  }

  if (d === "plans") return plans(chat, env);
  if (d === "topups") return topupMenu(chat, env);
  if (d.startsWith("sub:")) return buySubscription(q, d.slice(4), env);
  if (d.startsWith("topup:")) return createOrder(q, d.slice(6), env);

  if (d.startsWith("acc:") || d.startsWith("reject:")) {
    if (!admin(q.from.id, env)) return;

    const approve = d.startsWith("acc:");
    return processOrder(q, d.slice(approve ? 4 : 7), approve, env);
  }

  if (d.startsWith("topuppkg:")) {
    if (!admin(q.from.id, env)) return;

    const index = Number(d.slice(9));
    if (!Number.isInteger(index) || index < 0 || index > 4) return;

    await setState(chat, { action: "set_topup_package", index }, env);
    return say(chat, `Paket ${index + 1} dipilih.\nKirim nominal rupiah dan jumlah poin dipisahkan spasi.\nContoh: 5000 10`, env);
  }

  if (d.startsWith("price:")) {
    if (!admin(q.from.id, env)) return;

    const period = d.slice(6);
    const action = {
      photo: "set_price_photo",
      video: "set_price_video",
      weekly: "set_price_weekly",
      monthly: "set_price_monthly"
    }[period];

    if (!action) return;

    await setState(chat, { action }, env);
    return say(chat, `Masukkan harga baru dalam poin untuk ${period}.`, env);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("SARAH BOT AKTIF");
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    if (!env.BOT_TOKEN || !env.ADMIN_ID || !env.SARAH_KV) {
      return new Response("Konfigurasi Worker belum lengkap", { status: 500 });
    }

    try {
      const update = await request.json();

      if (update.message) {
        await handleMessage(update.message, env);
      }

      if (update.callback_query) {
        await api("answerCallbackQuery", {
          callback_query_id: update.callback_query.id
        }, env);

        await handleCallback(update.callback_query, env);
      }

      return new Response("OK");
    } catch (e) {
      console.error("SARAH worker error:", e);
      return new Response("OK");
    }
  }
};
