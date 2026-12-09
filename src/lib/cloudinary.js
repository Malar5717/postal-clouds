/* Browser-side Cloudinary uploads. The app has no backend, so uploads use an
   unsigned preset scoped to signature images. The returned secure URL is the
   durable copy; the compose editor still keeps the local PNG for recovery. */
/* `import.meta.env` is injected by Vite. Falling back to an empty object keeps
   this module importable in the dependency-free node:test runner too. */
const ENV = import.meta.env ?? {};
const CLOUD_NAME = ENV.VITE_CLOUDINARY_CLOUD_NAME?.trim() ?? "";
const UPLOAD_PRESET = ENV.VITE_CLOUDINARY_UPLOAD_PRESET?.trim() ?? "";

export function isCloudinaryConfigured() {
  return Boolean(CLOUD_NAME && UPLOAD_PRESET);
}

export async function uploadSignature(dataUrl) {
  if (!isCloudinaryConfigured()) {
    throw new Error("signature storage is not configured");
  }

  const formData = new FormData();
  formData.append("file", dataUrl);
  formData.append("upload_preset", UPLOAD_PRESET);
  /* Unsigned uploads cannot be destroyed with an API secret, but Cloudinary
     returns a one-shot delete token when this parameter is sent. It is stored
     next to the URL so account deletion can remove the file. */
  formData.append("return_delete_token", "true");

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUD_NAME)}/image/upload`,
    { method: "POST", body: formData },
  );

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error?.message || "could not upload signature");
  }

  const body = await response.json();
  const url = body?.secure_url || body?.url;

  if (!url) {
    throw new Error("cloudinary did not return a signature URL");
  }

  return {
    url,
    deleteToken:
      typeof body?.delete_token === "string" ? body.delete_token : null,
  };
}

/* Removes one uploaded signature using the delete token returned by the
   unsigned upload. Best effort: a missing token, a disabled preset option or a
   network failure must never block account deletion. */
export async function deleteSignatureByToken(token) {
  if (!CLOUD_NAME || typeof token !== "string" || !token) return false;

  try {
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUD_NAME)}/delete_by_token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }).toString(),
      },
    );

    return response.ok;
  } catch {
    return false;
  }
}

/* SignaturePad's canvas API needs a data URL. Fetch the stored image instead
   of handing a cross-origin URL to the canvas, which would taint it and make a
   later toDataURL() fail.

   Kept as the fallback while the direct CORS load below is verified against
   the live Cloudinary account. */
export async function imageUrlToDataUrl(url) {
  const response = await fetch(url, { mode: "cors" });

  if (!response.ok) {
    throw new Error("could not load signature");
  }

  const blob = await response.blob();

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(reader.error ?? new Error("could not read signature"));
    reader.readAsDataURL(blob);
  });
}

/* Direct CORS image load. `crossOrigin` is set before `src` so Cloudinary's
   response is fetched in CORS mode; the resulting element can be drawn onto
   the signature canvas without tainting it, which keeps toDataURL() usable.

   Rejects when the host does not send `Access-Control-Allow-Origin` for this
   origin, so callers can fall back to imageUrlToDataUrl(). */
export function loadSignatureImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("could not load signature"));
    image.src = url;
  });
}
