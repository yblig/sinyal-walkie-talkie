# Sinyal — design
Interpretation: walkie-talkie app for groups. Hold-to-talk voice clips, live location of
group members (only inside a group, end-to-end encrypted), find friends from phone
contacts, and a self-drawn floor plan ("Denah") with Wi-Fi fingerprint room detection
because GPS cannot tell rooms apart indoors.

## Pitch
Push-to-talk radio for your crew. Create a channel, invite friends, talk with one thumb,
see where everyone is on the map and even which room they are in at home.

## Backend (no account, no server to run)
- Public MQTT broker over WSS (default `wss://broker.emqx.io:8084/mqtt`, switchable in
  Settings: HiveMQ, Mosquitto, custom). All group members must use the same server.
- Everything group-related is AES-256-GCM encrypted with the group key; the broker only
  sees random topic ids and ciphertext. Group key = 32 random bytes, invite code
  `SNY-<base64url(key)>`, group id = sha256(key) prefix.
- Topics (`sinyal/v1/…`):
  - `dir/<sha256(phone)>` retained — directory entry encrypted with a key derived from the
    phone number (only people who know the number can read it): uid, name, color, ECDH pub.
  - `inbox/<uid>/<id>` retained — invites, ECDH(P-256)+AES-GCM to the recipient. Cleared after read.
  - `pres/<uid>` retained — online/offline (MQTT last will).
  - `g/<gid>/meta` retained — name, color, creator.
  - `g/<gid>/mem/<uid>` retained — member card: name, color, last seen, GPS loc + accuracy,
    battery, current room. Heartbeat 20 s, location push on move.
  - `g/<gid>/msg/<id>` retained — voice clip (opus/webm base64, ≤60 s), ping. Expire 24 h;
    any client clears expired retained messages.
  - `g/<gid>/plan/<planId>` retained — floor plan: rooms (rect in metres) + Wi-Fi fingerprints.

## Screens & flow
Splash → Onboarding (3 slides → profile: name, phone, colour → permissions) → Tabs:
- **Kanal**: channel cards (CH number + pseudo frequency, online count, last message),
  pending invites, Create (sheet), Join with code (sheet, paste from clipboard).
- **Channel** (stack): header (name, online, invite), segments Radio | Peta | Denah | Anggota.
  Radio: feed of voice bubbles with waveform + big PTT button (hold, or tap mode),
  RX/TX LEDs, auto-play incoming with squelch + roger beep, ping.
  Peta: Leaflet map, member markers with accuracy circles, fit, my location.
  Denah: floor plans of this group, avatars in their rooms; editor (draw/move/resize
  rooms on a 0.5 m grid, name/type, dimensions), record Wi-Fi in each room, test detect.
  Anggota: list with online, distance, room, battery; invite.
- **Peta**: all groups on one map, group filter chips.
- **Kontak**: sync contacts → "Pakai Sinyal" (invite to a channel) / "Belum pakai" (share
  download link). Manual number check.
- **Profil**: edit profile, location sharing (ghost mode), high accuracy, room detection,
  PTT mode, auto-play, sounds, vibration, notifications, theme, server, security info, reset.
Back button: close sheet → pop stack → first tab → press twice to exit.

## Art direction
Palette "Field Radio": bg #0c100e, surface #151b18, surface2 #1e2622, line #2a332e,
primary (signal orange) #ff7a1a, green #3ddc84, cyan #35d0ff, danger #ff4d4d, text #eef3ee, muted #8b9a91.
Light theme mirrors it. Fonts: Space Grotesk (titles, numbers), Inter (body), JetBrains Mono (codes, CH/freq).
Radio-hardware details: LCD-ish channel display, speaker-grill dot texture on PTT, LEDs.

## Audio
SFX from myinstants.com (walkie-talkie set): ptt_down (scanner tone), roger (roger beep),
incoming (walkie talkie cambio), squelch (cb radio static slice), join (police beep),
ping (police radio bleep), sent (rogerbeep 1). UI: generated tap/confirm/back/toggle/whoosh/error/success/cancel.

## Save data
Profile + identity keys, groups + keys, members, message meta (audio blobs in IndexedDB),
plans, settings, contacts found, invites.
