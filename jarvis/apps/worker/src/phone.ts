/** What an iPhone lets a web page open, once the user taps. Addresses are always built here, never taken from the model. */
export const PHONE_APPS = {
  "Phone": "tel:", "Messages": "sms:", "FaceTime": "facetime:", "Mail": "message://", "Calendar": "calshow://", "Reminders": "x-apple-reminderkit://", "Notes": "mobilenotes://", "Photos": "photos-redirect://",
  "Music": "music://", "Podcasts": "podcasts://", "Maps": "maps://", "Files": "shareddocuments://", "Shortcuts": "shortcuts://", "App Store": "itms-apps://apps.apple.com", "Find My": "findmy://", "Wallet": "shoebox://", "Health": "x-apple-health://", "Clock": "clock-alarm://", "TV": "videos://", "Books": "ibooks://",
  "WhatsApp": "whatsapp://", "Telegram": "tg://", "Signal": "sgnl://", "Viber": "viber://", "Messenger": "fb-messenger://", "Discord": "discord://", "Slack": "slack://", "Teams": "msteams://", "Zoom": "zoomus://",
  "Instagram": "instagram://app", "Facebook": "fb://", "X": "twitter://", "TikTok": "snssdk1233://", "Snapchat": "snapchat://", "YouTube": "youtube://", "LinkedIn": "linkedin://", "Reddit": "reddit://", "Pinterest": "pinterest://", "Twitch": "twitch://",
  "Spotify": "spotify://", "Netflix": "nflx://", "Gmail": "googlegmail://", "Google Maps": "comgooglemaps://", "Google Chrome": "googlechrome://", "Google Drive": "googledrive://", "Waze": "waze://", "Uber": "uber://", "Bolt": "bolt://", "Revolut": "revolut://", "Shazam": "shazam://", "ChatGPT": "chatgpt://", "Claude": "claude://",
} as const;
export type PhoneApp = keyof typeof PHONE_APPS;

const dial = (number: string) => number.replace(/[^\d+]/g, "");
export type PhoneRequest =
  | { do: "open_app"; app: PhoneApp }
  | { do: "message"; to: string; name: string; text: string; with: "Messages" | "WhatsApp" }
  | { do: "facetime"; to: string; name: string; audio: boolean }
  | { do: "directions"; destination: string }
  | { do: "shortcut"; shortcut: string; input?: string };

export function phoneLink(r: PhoneRequest): { url: string; label: string } {
  const q = encodeURIComponent;
  switch (r.do) {
    case "open_app": return { url: PHONE_APPS[r.app], label: `Open ${r.app}` };
    case "message": return r.with === "WhatsApp"
      ? { url: `https://wa.me/${dial(r.to).replace("+", "")}?text=${q(r.text)}`, label: `WhatsApp ${r.name}` }
      : { url: `sms:${dial(r.to)}&body=${q(r.text)}`, label: `Text ${r.name}` };
    case "facetime": return { url: `facetime${r.audio ? "-audio" : ""}:${r.to.includes("@") ? q(r.to) : dial(r.to)}`, label: `FaceTime ${r.name}` };
    case "directions": return { url: `https://maps.apple.com/?daddr=${q(r.destination)}`, label: `Directions to ${r.destination}` };
    case "shortcut": return { url: `shortcuts://run-shortcut?name=${q(r.shortcut)}${r.input ? `&input=text&text=${q(r.input)}` : ""}`, label: `Run ${r.shortcut}` };
  }
}
