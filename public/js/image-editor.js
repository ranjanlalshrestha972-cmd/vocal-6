/* =========================================================
   LEADERBOARD IMAGE ADJUSTMENT EDITOR
   ========================================================= */
window.ImageEditor = (() => {
  const $ = s => document.querySelector(s);
  const dialog = $("#imageEditorDialog");
  const canvas = $("#editorCanvas");
  const ctx = canvas.getContext("2d");
  const zoomInput = $("#editorZoom");
  const xInput = $("#editorOffsetX");
  const yInput = $("#editorOffsetY");
  const aspectSelect = $("#editorAspect");
  const message = $("#editorMessage");

  let state = { zoom: 1, offsetX: 0, offsetY: 0, cropAspect: 1 };
  let image = null;
  let onApplyCallback = null;
  let dragging = false;
  let lastPointer = null;

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  function syncInputs() {
    zoomInput.value = String(state.zoom);
    xInput.value = String(state.offsetX);
    yInput.value = String(state.offsetY);
    aspectSelect.value = ["1", "1.3333", "0.75", "1.7778"].includes(String(state.cropAspect))
      ? String(state.cropAspect)
      : "1";
    $("#editorZoomValue").textContent = `${state.zoom.toFixed(2)}×`;
    $("#editorXValue").textContent = `${Math.round(state.offsetX * 100)}%`;
    $("#editorYValue").textContent = `${Math.round(state.offsetY * 100)}%`;
  }

  function outputSize(aspect) {
    const w = 900;
    return { w, h: Math.round(w / aspect) };
  }

  function draw() {
    if (!image) return;
    const aspect = Number(aspectSelect.value) || 1;
    const { w, h } = outputSize(aspect);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#080711";
    ctx.fillRect(0, 0, w, h);

    const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight) * state.zoom;
    const drawW = image.naturalWidth * scale;
    const drawH = image.naturalHeight * scale;
    let dx = (w - drawW) / 2 + state.offsetX * w * 0.5;
    let dy = (h - drawH) / 2 + state.offsetY * h * 0.5;
    dx = clamp(dx, w - drawW, 0);
    dy = clamp(dy, h - drawH, 0);
    ctx.drawImage(image, dx, dy, drawW, drawH);
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (!String(src).startsWith("data:")) img.crossOrigin = "anonymous";
      img.onload = () => {
        if (img.naturalWidth < 120 || img.naturalHeight < 120) {
          reject(new Error("Image must be at least 120 × 120 pixels."));
          return;
        }
        if (img.naturalWidth > 6000 || img.naturalHeight > 6000) {
          reject(new Error("Image dimensions must not exceed 6000 × 6000 pixels."));
          return;
        }
        resolve(img);
      };
      img.onerror = () => reject(new Error("Could not load this image for editing."));
      img.src = src;
    });
  }

  function setMessage(text, ok = false) {
    message.textContent = text;
    message.className = `form-message${ok ? " success" : ""}`;
  }

  async function open({ source, adjustments, title, onApply }) {
    try {
      image = await loadImage(source);
    } catch (error) {
      toast(error.message);
      return;
    }
    state = {
      zoom: clamp(Number(adjustments?.zoom) || 1, 1, 4),
      offsetX: clamp(Number(adjustments?.offsetX) || 0, -1, 1),
      offsetY: clamp(Number(adjustments?.offsetY) || 0, -1, 1),
      cropAspect: Number(adjustments?.cropAspect) || 1
    };
    onApplyCallback = onApply;
    $("#editorTitle").textContent = title || "ADJUST PHOTO";
    setMessage("Drag the image to reposition. Use the sliders to zoom and crop.");
    syncInputs();
    draw();
    if (!dialog.open) dialog.showModal();
  }

  function canvasBlob() {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not render adjusted image.")), "image/jpeg", 0.9);
    });
  }

  zoomInput.addEventListener("input", () => { state.zoom = Number(zoomInput.value); syncInputs(); draw(); });
  xInput.addEventListener("input", () => { state.offsetX = Number(xInput.value); syncInputs(); draw(); });
  yInput.addEventListener("input", () => { state.offsetY = Number(yInput.value); syncInputs(); draw(); });
  aspectSelect.addEventListener("change", () => { state.cropAspect = Number(aspectSelect.value); draw(); });

  $("#editorZoomIn").addEventListener("click", () => { state.zoom = clamp(state.zoom + 0.15, 1, 4); syncInputs(); draw(); });
  $("#editorZoomOut").addEventListener("click", () => { state.zoom = clamp(state.zoom - 0.15, 1, 4); syncInputs(); draw(); });
  $("#editorReset").addEventListener("click", () => {
    state = { zoom: 1, offsetX: 0, offsetY: 0, cropAspect: 1 };
    syncInputs();
    draw();
  });
  $("#editorCloseBtn").addEventListener("click", () => dialog.close());

  canvas.addEventListener("pointerdown", e => {
    dragging = true;
    lastPointer = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    if (!dragging || !lastPointer) return;
    const rect = canvas.getBoundingClientRect();
    state.offsetX = clamp(state.offsetX + ((e.clientX - lastPointer.x) / rect.width) * 2, -1, 1);
    state.offsetY = clamp(state.offsetY + ((e.clientY - lastPointer.y) / rect.height) * 2, -1, 1);
    lastPointer = { x: e.clientX, y: e.clientY };
    syncInputs();
    draw();
  });
  const stopDrag = () => { dragging = false; lastPointer = null; };
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);

  $("#editorApply").addEventListener("click", async () => {
    try {
      const blob = await canvasBlob();
      const file = new File([blob], `adjusted-${Date.now()}.jpg`, { type: "image/jpeg" });
      if (typeof onApplyCallback === "function") {
        await onApplyCallback(file, {
          ...state,
          cropX: 0,
          cropY: 0,
          cropW: 1 / state.zoom,
          cropH: 1 / state.zoom
        });
      }
      setMessage("Adjusted image preview applied. Click SAVE to publish.", true);
      dialog.close();
    } catch (error) {
      setMessage(error.message);
    }
  });

  return { open };
})();
