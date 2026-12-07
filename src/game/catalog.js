// Game modes, roles, skills and "how to play" texts (Indonesian).
export const GAMES = {
  hide: {
    name: 'Petak Umpet', emoji: '🙈', color: '#b678ff', min: 2,
    tagline: 'Seeker nyari tanpa liat peta. Cuma bisa ngandelin skill.',
    roles: { seeker: 'Seeker', hider: 'Hider' },
    how: [
      'Host pilih area main (lingkaran di peta) dan siapa jadi Seeker.',
      'Waktu ngumpet: layar Seeker gelap, Seeker merem & hitung. Hider lari ngumpet di dalam area.',
      'Seeker NGGAK bisa liat posisi siapa pun di peta. Pakai skill buat nyari.',
      'Kalau Seeker udah deket (±15 m), tombol TANGKAP nyala. Hider yang ketemu juga bisa pencet "Aku ketangkep".',
      'Keluar area = posisi kamu langsung dibocorin ke Seeker.',
      'Seeker menang kalau semua Hider ketangkep sebelum waktu habis. Kalau nggak, Hider menang.'
    ]
  },
  zombie: {
    name: 'Zombie', emoji: '🧟', color: '#3ddc84', min: 2,
    tagline: 'Yang kegigit ikut jadi zombie. Bertahan sampai waktu habis!',
    roles: { zombie: 'Zombie', human: 'Manusia' },
    how: [
      'Satu orang mulai jadi Zombie, sisanya Manusia.',
      '20 detik pertama Manusia kabur dulu.',
      'Zombie nggak bisa liat Manusia di peta, cuma lewat skill Radar & Nguping.',
      'Manusia bisa liat Zombie yang deket (60 m) di peta. Lari!',
      'Zombie deket Manusia (±15 m) → pencet GIGIT. Manusia itu jadi Zombie.',
      'Manusia terakhir yang selamat sampai waktu habis menang. Kalau semua kegigit, Zombie menang.'
    ]
  },
  treasure: {
    name: 'Harta Karun', emoji: '💰', color: '#ffd23f', min: 1,
    tagline: 'Harta diumpetin acak di sekitar. Cari pakai panas–dingin.',
    roles: { player: 'Pemburu' },
    how: [
      'Host pilih area. Sinyal nyebar harta di titik acak di dalam area.',
      'Harta nggak kelihatan di peta. Layar cuma bilang Dingin / Hangat / Panas.',
      'Skill Pindai nunjukin arah & jarak pasti ke harta terdekat sebentar.',
      'Udah deket (±15 m)? Pencet AMBIL. Harta emas = 3 poin, perak = 1 poin.',
      'Semua harta keambil atau waktu habis → poin terbanyak menang. Bisa main sendirian juga!'
    ]
  },
  zone: {
    name: 'Kuasai Zona', emoji: '👑', color: '#ff7a1a', min: 2,
    tagline: 'Zona muncul pindah-pindah. Diem di dalamnya buat dapet poin.',
    roles: { player: 'Pemain' },
    how: [
      'Zona (lingkaran oranye) muncul di titik acak di dalam area.',
      'Tiap 5 detik kamu di dalam zona = +1 poin.',
      'Zona pindah tiap 90 detik. Lari ke zona baru duluan!',
      'Waktu habis → poin terbanyak menang.'
    ]
  }
};

// cooldown in seconds
export const SKILLS = {
  listen: { name: 'Nguping', icon: '👂', cd: 60, desc: 'Dengerin suara sekitar HP lawan selama 10 detik' },
  radar: { name: 'Radar', icon: '📡', cd: 30, desc: 'Jarak ke lawan terdekat' },
  ping: { name: 'Bunyiin', icon: '🔔', cd: 45, desc: 'HP lawan bunyi keras 2 detik' },
  hotcold: { name: 'Panas–Dingin', icon: '🔥', cd: 60, desc: '20 detik: makin deket atau makin jauh?' },
  flash: { name: 'Kilat', icon: '⚡', cd: 120, desc: 'Posisi 1 lawan kebongkar 6 detik (±25 m)' },
  silent: { name: 'Diem', icon: '🤫', cd: 90, desc: '30 detik kebal Nguping & Bunyiin' },
  peek: { name: 'Intip', icon: '👀', cd: 45, desc: 'Liat posisi pemburu 6 detik' },
  decoy: { name: 'Umpan', icon: '🎭', cd: 120, desc: 'Bikin posisi palsu di radar lawan 40 detik' },
  roar: { name: 'Raung', icon: '🔊', cd: 40, desc: 'HP manusia bunyi keras 2 detik' },
  scan: { name: 'Pindai', icon: '🧭', cd: 25, desc: 'Arah & jarak pasti ke harta 8 detik' }
};

export const ROLE_SKILLS = {
  'hide:seeker': ['listen', 'radar', 'ping', 'hotcold', 'flash'],
  'hide:hider': ['silent', 'peek', 'decoy'],
  'zombie:zombie': ['radar', 'listen', 'roar'],
  'zombie:human': ['silent', 'peek', 'decoy'],
  'treasure:player': ['scan'],
  'zone:player': []
};
