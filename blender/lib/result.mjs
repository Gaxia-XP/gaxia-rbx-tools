/**
 * blender/lib/result.mjs
 * Turn an add-on result into MCP content. A result carrying `image_base64`, or
 * `images` (one per view of a render), becomes a JSON text block (without the
 * bytes) plus an image block each, so the model sees the pictures instead of a
 * wall of base64.
 */
const imageBlock = ({ image_base64: data, mime = "image/png" }) => ({ type: "image", data, mimeType: mime });

export function toContent(result) {
  const isError = !!(result && typeof result === "object" && result.error);
  const failed = isError ? { isError: true } : {};
  if (result && Array.isArray(result.images)) {
    const { images, ...rest } = result;
    return { content: [{ type: "text", text: JSON.stringify(rest) }, ...images.map(imageBlock)], ...failed };
  }
  if (result && typeof result === "object" && typeof result.image_base64 === "string") {
    const { image_base64, mime, ...rest } = result;
    return { content: [{ type: "text", text: JSON.stringify(rest) }, imageBlock({ image_base64, mime })], ...failed };
  }
  return { content: [{ type: "text", text: JSON.stringify(result) }], ...failed };
}

/** Whether the add-on rendered without the `views` or `frame` it was given: it is older than they are. */
export function addonIgnored(tool, args, result) {
  if (tool !== "blender_view" || args.action !== "render" || typeof result?.image_base64 !== "string") return false;
  return args.views !== undefined || (args.frame !== undefined && result.frame === undefined);
}
