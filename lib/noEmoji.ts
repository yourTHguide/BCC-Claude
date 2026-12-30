// WhatsApp on a computer turns emojis in a ready-made message into "�", so
// links that open WhatsApp with a message leave them out.
const EMOJI = new RegExp('[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{27BF}]\\uFE0F?', 'gu')
export const noEmoji = (text: string) => text.replace(EMOJI, '').replace(/ {2,}/g, ' ').replace(/^ | $/gm, '')
