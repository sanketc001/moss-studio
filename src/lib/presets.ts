import type { Box, Subject } from './types';

export interface Preset {
  id: string;
  name: string;
  blurb: string;
  subjects: Subject[];
  /** Output aspect ratio, width / height. */
  aspect: number;
  /** MOSS Image Edit instruction (reference photo path). {subject} = "the product" etc. */
  instruction: string;
  /** Text-to-image caption (no reference). {subject} = user's description. */
  caption: string;
  /** Post-style presets: headline + subject placement rendered via MOSS layout JSON. */
  post?: { text: Omit<Box, 'id' | 'text' | 'label'>; subject: Omit<Box, 'id' | 'text' | 'label'> };
}

const KEEP: Record<Subject, string> = {
  product: 'Keep {noun} identical to the photo: same shape, proportions, colors, materials, label, logo, screen and details. Do not turn it into a different object.',
  place: "Keep the place's recognizable architecture, landmarks and layout unchanged.",
  person: "Keep the person's face, identity, skin tone, hairstyle and features exactly unchanged.",
};

export const SUBJECT_NOUN: Record<Subject, string> = { product: 'the product', place: 'the place', person: 'the person' };

export const PRESETS: Preset[] = [
  // ---------- product ----------
  {
    id: 'p-studio', name: 'Studio White', blurb: 'Clean e-commerce packshot', subjects: ['product'], aspect: 1,
    instruction: 'Place {subject} on a seamless pure white studio background with soft diffused lighting and a gentle contact shadow, centered, sharp focus.',
    caption: 'Professional e-commerce studio photograph of {subject} on a seamless pure white background, soft diffused lighting, gentle contact shadow, centered, sharp focus.',
  },
  {
    id: 'p-lifestyle', name: 'Lifestyle', blurb: 'In use, warm home setting', subjects: ['product'], aspect: 4 / 5,
    instruction: 'Place {subject} in a warm, styled lifestyle scene on a light oak table by a sunlit window with soft natural light and shallow depth of field.',
    caption: 'Lifestyle photograph of {subject} on a light oak table by a sunlit window, warm natural light, shallow depth of field, cozy styled home interior.',
  },
  {
    id: 'p-luxury', name: 'Luxury Noir', blurb: 'Dark, moody, premium', subjects: ['product'], aspect: 4 / 5,
    instruction: 'Place {subject} on a black marble pedestal against a deep charcoal backdrop with dramatic rim lighting, subtle gold reflections and a premium luxury mood.',
    caption: 'Luxury advertising photograph of {subject} on a black marble pedestal, deep charcoal backdrop, dramatic rim lighting, subtle gold reflections.',
  },
  {
    id: 'p-flatlay', name: 'Flat Lay', blurb: 'Top-down styled props', subjects: ['product'], aspect: 1,
    instruction: 'Show {subject} as a top-down flat lay on a pastel paper background surrounded by tasteful complementary props, even soft light.',
    caption: 'Top-down flat lay photograph of {subject} on a pastel paper background surrounded by tasteful complementary props, even soft light.',
  },
  {
    id: 'p-splash', name: 'Splash', blurb: 'Dynamic liquid & motion', subjects: ['product'], aspect: 4 / 5,
    instruction: 'Show {subject} frozen mid-air with a dynamic splash of water and color droplets around it against a vivid gradient background, high-speed photography.',
    caption: 'High-speed commercial photograph of {subject} frozen mid-air with a dynamic water splash and droplets, vivid gradient background.',
  },
  {
    id: 'p-ad', name: 'Ad Poster', blurb: 'Social ad with headline', subjects: ['product'], aspect: 4 / 5,
    instruction: 'Turn this into a bold social media ad poster: {subject} as the hero on a vibrant color-block background with the headline "{headline}" in large bold modern type at the top.',
    caption: 'Bold social media advertising poster featuring {subject} as the hero on a vibrant color-block background, large bold headline at the top.',
    post: { text: { x: 0.08, y: 0.05, w: 0.84, h: 0.17, prompt: 'large bold modern sans-serif headline, high contrast' }, subject: { x: 0.15, y: 0.28, w: 0.7, h: 0.66, prompt: '' } },
  },
  // ---------- place ----------
  {
    id: 'l-golden', name: 'Golden Hour', blurb: 'Warm sunset glow', subjects: ['place'], aspect: 3 / 2,
    instruction: 'Change the lighting of {subject} to golden hour at sunset with warm low sun, long soft shadows and a glowing sky.',
    caption: 'Golden hour photograph of {subject} at sunset, warm low sun, long soft shadows, glowing sky.',
  },
  {
    id: 'l-neon', name: 'Neon Night', blurb: 'Rainy cyber night', subjects: ['place'], aspect: 3 / 2,
    instruction: 'Turn {subject} into a rainy night scene lit by neon signs, wet reflective ground and cinematic teal and magenta tones.',
    caption: 'Cinematic rainy night photograph of {subject} lit by neon signs, wet reflective ground, teal and magenta tones.',
  },
  {
    id: 'l-winter', name: 'Snow Season', blurb: 'Fresh snowfall', subjects: ['place'], aspect: 3 / 2,
    instruction: 'Transform {subject} into a winter scene with fresh snow covering surfaces, gentle falling snowflakes and cool soft daylight.',
    caption: 'Winter photograph of {subject} with fresh snow, gentle falling snowflakes, cool soft daylight.',
  },
  {
    id: 'l-watercolor', name: 'Watercolor', blurb: 'Painted travel sketch', subjects: ['place'], aspect: 3 / 2,
    instruction: 'Repaint {subject} as a loose watercolor travel sketch with ink linework, soft washes and visible paper texture.',
    caption: 'Loose watercolor travel sketch of {subject} with ink linework, soft washes, visible paper texture.',
  },
  {
    id: 'l-poster', name: 'Travel Poster', blurb: 'Vintage poster + title', subjects: ['place'], aspect: 2 / 3,
    instruction: 'Turn {subject} into a vintage mid-century travel poster with flat bold colors and the title "{headline}" in large retro lettering at the top.',
    caption: 'Vintage mid-century travel poster of {subject}, flat bold colors, screen-print texture, large retro title lettering at the top.',
    post: { text: { x: 0.08, y: 0.04, w: 0.84, h: 0.14, prompt: 'large retro travel-poster lettering' }, subject: { x: 0.05, y: 0.22, w: 0.9, h: 0.74, prompt: '' } },
  },
  // ---------- person ----------
  {
    id: 'h-headshot', name: 'Pro Headshot', blurb: 'LinkedIn-ready portrait', subjects: ['person'], aspect: 4 / 5,
    instruction: 'Keep the same person in the same pose and framing. Only change the background to a soft neutral gray studio backdrop, change the clothing to a smart navy blazer, and use flattering softbox lighting.',
    caption: 'Professional corporate headshot of {subject} in smart business attire, soft neutral gray studio backdrop, flattering softbox lighting.',
  },
  {
    id: 'h-cinematic', name: 'Cinematic', blurb: 'Film still look', subjects: ['person'], aspect: 16 / 9,
    instruction: 'Keep the same person in the same pose. Turn the photo into a cinematic film still with moody teal and orange grading, soft haze and shallow depth of field.',
    caption: 'Cinematic film still of {subject}, anamorphic framing, moody teal and orange grade, soft haze, shallow depth of field.',
  },
  {
    id: 'h-editorial', name: 'Fashion Editorial', blurb: 'High-fashion shoot', subjects: ['person'], aspect: 3 / 4,
    instruction: 'Keep the same person in the same pose and framing. Only change the background to a bold colored seamless studio backdrop, restyle the outfit as high fashion, and use hard flash lighting.',
    caption: 'High-fashion editorial photograph of {subject}, bold colored seamless backdrop, hard flash lighting, confident pose.',
  },
  {
    id: 'h-illustration', name: 'Illustrated', blurb: 'Stylized digital art', subjects: ['person'], aspect: 4 / 5,
    instruction: 'Redraw {subject} as a stylized digital illustration with clean linework, cel shading and a soft gradient background.',
    caption: 'Stylized digital illustration portrait of {subject}, clean linework, cel shading, soft gradient background.',
  },
  {
    id: 'h-cover', name: 'Magazine Cover', blurb: 'Cover with masthead', subjects: ['person'], aspect: 3 / 4,
    instruction: 'Keep the same person in the same pose. Turn the photo into a glossy magazine cover: add the masthead "{headline}" in large elegant serif type across the top, behind the head, with polished studio color grading.',
    caption: 'Glossy fashion magazine cover featuring {subject}, studio lighting, large elegant serif masthead across the top.',
    post: { text: { x: 0.05, y: 0.03, w: 0.9, h: 0.16, prompt: 'large elegant serif magazine masthead' }, subject: { x: 0.1, y: 0.18, w: 0.8, h: 0.82, prompt: '' } },
  },
  // ---------- any ----------
  {
    id: 'a-story', name: 'Story 9:16', blurb: 'Vertical social story', subjects: ['product', 'place', 'person'], aspect: 9 / 16,
    instruction: 'Restyle the photo of {subject} with vibrant, bold, trendy color grading, saturated gradient lighting and a clean modern backdrop. It is a photograph, not a screenshot: no app interface, icons or buttons.',
    caption: 'Vertical social media story image of {subject}, vibrant trendy color grading, clean composition.',
  },
];

export const presetsFor = (s: Subject) => PRESETS.filter((p) => p.subjects.includes(s));

export function fill(t: string, vars: Record<string, string>) {
  return t.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

/** "A black Jio phone." → "the black Jio phone" */
export function nounFor(subject: Subject, description = '') {
  const d = description.trim().replace(/[.\s]+$/, '').replace(/^(a|an|the|my|our)\s+/i, '');
  return d ? `the ${d}` : SUBJECT_NOUN[subject];
}

export function editInstruction(p: Preset, subject: Subject, headline: string, description = '') {
  const noun = nounFor(subject, description);
  // naming the subject matters: with just "the product" MOSS re-imagines it (a phone became a soap bottle)
  let t = (subject === 'person' ? 'Same person, same face. ' : `Use the exact ${noun.replace(/^the /, '')} from the photo. `) + fill(p.instruction, { subject: noun, headline: headline || defaultHeadline(subject) });
  // without these MOSS tends to invent filler gibberish text
  t += p.post
    ? ' The headline is the only new text in the image: no other words, captions, taglines or logos.'
    : ` Do not add any new text or logos beyond what is already on ${noun}.`;
  t += ' ' + KEEP[subject].split("{noun}").join(noun);
  return t;
}

export const defaultHeadline = (s: Subject) => ({ product: 'NEW DROP', place: 'EXPLORE', person: 'ICON' })[s];
