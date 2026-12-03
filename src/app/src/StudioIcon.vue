<script setup>
defineProps({
  name: { type: String, default: 'video' },
  size: { type: [Number, String], default: 24 }
});
</script>

<template>
  <svg
    class="studio-icon"
    xmlns="http://www.w3.org/2000/svg"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <g v-if="name === 'home'">
      <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1V10Z"/>
    </g>
    <g v-else-if="name === 'settings'">
      <path d="M3 6h18M3 18h18"/><circle cx="8" cy="6" r="3" fill="var(--v12-surface-white, white)"/><circle cx="16" cy="18" r="3" fill="var(--v12-surface-white, white)"/>
    </g>
    <path v-else-if="name === 'plus'" d="M12 5v14M5 12h14"/>
    <g v-else-if="name === 'refresh'"><path d="M20 4v6h-6M4 20v-6h6M5.4 8a7.5 7.5 0 0 1 12.4-3L20 10M4 14l2.2 5A7.5 7.5 0 0 0 18.6 16"/></g>
    <g v-else-if="name === 'eye'"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></g>
    <path v-else-if="name === 'star'" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>
    <g v-else-if="name === 'volume'"><path d="M4 9h4l5-4v14l-5-4H4V9ZM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/></g>
    <g v-else-if="name === 'upload'"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></g>
    <g v-else-if="name === 'logo'">
      <circle cx="12" cy="12" r="1.2" />
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" />
    </g>
    <g v-else-if="name === 'video'">
      <rect x="2.7" y="5.5" width="13" height="13" rx="1.7" />
      <path d="m15.7 9 5.6-3v12l-5.6-3M6 8.5h4" />
    </g>
    <g v-else-if="name === 'tasks'">
      <path d="M8 4H5.8A1.8 1.8 0 0 0 4 5.8v14.4A1.8 1.8 0 0 0 5.8 22h12.4a1.8 1.8 0 0 0 1.8-1.8V5.8A1.8 1.8 0 0 0 18.2 4H16" />
      <rect x="8" y="2" width="8" height="5" rx="1.5" />
      <path d="M8 12h8M8 16h5" />
    </g>
    <g v-else-if="name === 'library'">
      <path d="M19.5 21H6.2A2.2 2.2 0 0 1 4 18.8V4.2A2.2 2.2 0 0 1 6.2 2h13.3v19ZM4 18.8a2.2 2.2 0 0 1 2.2-2.2h13.3M9 2v9l3-2 3 2V2" />
    </g>
    <g v-else-if="name === 'monitor'">
      <rect x="3" y="3.5" width="18" height="13" rx="1" />
      <path d="M8 21h8M12 16.5V21" />
    </g>
    <g v-else-if="name === 'mic'">
      <rect x="8" y="2" width="8" height="13" rx="4" />
      <path d="M5 10.5V12a7 7 0 0 0 14 0v-1.5M12 19v3M8.5 22h7" />
    </g>
    <g v-else-if="name === 'subtitle'">
      <rect x="3" y="3" width="18" height="17" rx="1.5" />
      <path d="m7.5 15 4.5-9 4.5 9M9 12h6M8 23l4-3" />
    </g>
    <g v-else-if="name === 'music'">
      <path d="M9 17V5l11-3v13M9 9l11-3" />
      <ellipse cx="5.7" cy="18" rx="3.3" ry="2.8" transform="rotate(-16 5.7 18)" />
      <ellipse cx="16.7" cy="16" rx="3.3" ry="2.8" transform="rotate(-16 16.7 16)" />
    </g>
    <g v-else-if="name === 'image'">
      <rect x="3" y="3" width="18" height="18" rx="1.8" />
      <circle cx="8.2" cy="8.2" r="1.6" />
      <path d="m3 17 6-6 4 4 3-3 5 5" />
    </g>
    <path v-else-if="name === 'chevron'" d="m7 9.5 5 5 5-5" />
    <path v-else-if="name === 'play'" d="M7 4.6c0-.9 1-1.5 1.8-1l12 7.3a1.3 1.3 0 0 1 0 2.2l-12 7.3c-.8.5-1.8-.1-1.8-1Z" fill="currentColor" stroke="none" />
    <g v-else-if="name === 'pause'" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></g>
    <g v-else-if="name === 'sparkles'">
      <path d="m11 3 2.3 6.7L20 12l-6.7 2.3L11 21l-2.3-6.7L2 12l6.7-2.3L11 3ZM20 2v5M17.5 4.5h5M21 17v4M19 19h4" />
    </g>
    <g v-else-if="name === 'swap'">
      <path d="m17 3 4 4-4 4M21 7H7a4 4 0 0 0-4 4M7 21l-4-4 4-4M3 17h14a4 4 0 0 0 4-4" />
    </g>
    <g v-else-if="name === 'trash'">
      <path d="M3.5 6.5h17M9 6.5V3h6v3.5M5.5 6.5l1 14h11l1-14M10 10.5V17M14 10.5V17" />
    </g>
    <g v-else-if="name === 'info'">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10.5v6M12 7.5h.01" />
    </g>
    <path v-else-if="name === 'check'" d="m5.5 12 4.2 4.2 8.8-9" />
    <g v-else-if="name === 'phone'">
      <rect x="5.5" y="1.5" width="13" height="21" rx="1.8" />
      <path d="M10 4h4M11 19.5h2" />
    </g>
    <path v-else-if="name === 'douyin'" d="M13.5 2h3.3c.5 3.1 1.9 4.8 5 5.2v3.4a10.2 10.2 0 0 1-5-1.8v7.4a6.6 6.6 0 1 1-5.6-6.5v3.5a3.1 3.1 0 1 0 2.3 3V2Z" fill="currentColor" stroke="none" />
    <g v-else-if="name === 'xiaohongshu'">
      <path d="M12 6.2C10.6.6 3.5 1.3 4 6.4c.3 2.8 4 4.2 8 4.8 4-.6 7.7-2 8-4.8.5-5.1-6.6-5.8-8-.2ZM12 13.4c-3.2.1-6 1.6-7.2 4.8-1.4 3.8 1.2 4.4 3 1.4L12 13.4Zm0 0c3.2.1 6 1.6 7.2 4.8 1.4 3.8-1.2 4.4-3 1.4L12 13.4ZM12 11.2v2.2" />
    </g>
    <g v-else-if="name === 'shipinhao'">
      <path d="M4 5.8c0-2.2 1.8-3.2 3.8-2.1l13.1 7.1c1.3.7 1.3 2 0 2.7L7.8 20.6C5.8 21.7 4 20.7 4 18.5V5.8Z" />
      <path d="m9.5 8.8 6 3.3-6 3.3V8.8Z" />
      <path d="M1.2 9v6" />
    </g>
    <g v-else-if="name === 'download'">
      <path d="M12 2.5v12m-4-4 4 4 4-4M4 15v6h16v-6" />
    </g>
    <g v-else-if="name === 'folder'">
      <path d="M3 6.5V4.7A1.7 1.7 0 0 1 4.7 3H10l2.5 3H20a1 1 0 0 1 1 1v13H3V6.5ZM3 8h18" />
    </g>
    <path v-else-if="name === 'expand'" d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5" />
    <g v-else-if="name === 'edit'">
      <path d="m4 16 11.9-12a1.6 1.6 0 0 1 2.2 0l1.8 1.8a1.6 1.6 0 0 1 0 2.2L8 20l-5 1 1-5ZM13.5 6.5l4 4M12 21h9" />
    </g>
    <g v-else-if="name === 'timer'">
      <circle cx="12" cy="14" r="8" />
      <path d="M12 10v4l2.5 1.5M9 2h6M12 2v4M18.5 5.5 20 7" />
    </g>
    <g v-else-if="name === 'aspect'">
      <path d="M7 3H3v4M17 3h4v4M21 17v4h-4M7 21H3v-4" />
      <rect x="6" y="7.5" width="12" height="9" rx=".8" />
    </g>
    <g v-else-if="name === 'speed'">
      <path d="M3.5 18.5a10 10 0 1 1 17 0H3.5ZM12 6v2M6 9l1.5 1.5M18 9l-1.5 1.5M12 15l4-4" />
      <circle cx="12" cy="15" r="1" fill="currentColor" />
    </g>
    <g v-else-if="name === 'hd'">
      <rect x="1.8" y="4" width="20.4" height="16" rx="2" />
      <path d="M6 8v8M11 8v8M6 12h5M15 8v8h2a3 3 0 0 0 3-3v-2a3 3 0 0 0-3-3h-2Z" />
    </g>
    <path v-else-if="name === 'arrowleft'" d="M21 12H3m7-7-7 7 7 7" />
  </svg>
</template>

<style scoped>
.studio-icon {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: middle;
}
</style>
