/** Pictures uploaded in full quality: up to 3000 px, in the "hd" folder. */
const HD_UPLOAD =
  /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/[^?]*\/hd\/[^?]+\.webp)$/;

/**
 * The picture for a product card. Cards are at most about 400 px wide, so a
 * 1200 px copy is sharp on any screen and a list of cards still loads fast.
 * The copy is made at upload (see EAGER_PRESETS in the API). Every other
 * picture is returned as it is.
 */
export function cardImage(url: string): string {
  return url.replace(HD_UPLOAD, '$1c_limit,q_95,w_1200/$2');
}
