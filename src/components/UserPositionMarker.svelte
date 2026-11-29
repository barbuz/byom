<script>
  import { drawUserMarker } from '../lib/draw.js';

  let {
    position = null,
    geoTransform = null,
    transform = { scale: 1, translateX: 0, translateY: 0, rotation: 0 },
    imageWidth = 0,
    imageHeight = 0,
  } = $props();

  export function drawUserPosition(ctx) {
    drawUserMarker(ctx, position, geoTransform, transform, imageWidth, imageHeight);
  }
</script>
