<script>
  import { drawUserMarker } from '../lib/draw.js';
  import { DEFAULT_OVERLAY_COLOR } from '../lib/overlayColor.js';

  let {
    position = null,
    geoTransform = null,
    transform = { scale: 1, translateX: 0, translateY: 0, rotation: 0 },
    imageWidth = 0,
    imageHeight = 0,
    color = DEFAULT_OVERLAY_COLOR,
  } = $props();

  export function drawUserPosition(ctx) {
    drawUserMarker(ctx, position, geoTransform, transform, imageWidth, imageHeight, { color });
  }
</script>
