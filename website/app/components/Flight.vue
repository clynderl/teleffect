<template>
  <svg class="flight" viewBox="0 0 760 580" fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="aura">
        <stop stop-color="#675bff" stop-opacity=".42" />
        <stop offset=".52" stop-color="#5341d9" stop-opacity=".16" />
        <stop offset="1" stop-color="#4d41d9" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="wing" x1="176" y1="213" x2="610" y2="82" gradientUnits="userSpaceOnUse">
        <stop stop-color="#6761da" />
        <stop offset=".23" stop-color="#aaa5ff" />
        <stop offset=".46" stop-color="#e1e2ff" />
        <stop offset=".72" stop-color="#9c9bff" />
        <stop offset="1" stop-color="#fbfdff" />
      </linearGradient>
      <linearGradient id="side" x1="397" y1="179" x2="526" y2="436" gradientUnits="userSpaceOnUse">
        <stop stop-color="#e8edff" />
        <stop offset=".16" stop-color="#b3baff" />
        <stop offset=".43" stop-color="#817bf6" />
        <stop offset=".81" stop-color="#5d46db" />
        <stop offset="1" stop-color="#39268d" />
      </linearGradient>
      <linearGradient id="fold" x1="312" y1="291" x2="360" y2="346" gradientUnits="userSpaceOnUse">
        <stop stop-color="#8685ff" />
        <stop offset=".22" stop-color="#5850d0" />
        <stop offset=".76" stop-color="#30218c" />
        <stop offset="1" stop-color="#150e55" />
      </linearGradient>
      <linearGradient id="back" x1="344" y1="424" x2="404" y2="318" gradientUnits="userSpaceOnUse">
        <stop stop-color="#8373e6" />
        <stop offset=".44" stop-color="#4430ae" />
        <stop offset="1" stop-color="#211569" />
      </linearGradient>
      <linearGradient id="rim" x1="181" y1="230" x2="599" y2="218" gradientUnits="userSpaceOnUse">
        <stop stop-color="#c8caff" />
        <stop offset=".4" stop-color="#7b75ff" />
        <stop offset=".81" stop-color="white" />
        <stop offset="1" stop-color="#dce4ff" />
      </linearGradient>
      <linearGradient id="streak" x1="54" y1="466" x2="418" y2="218" gradientUnits="userSpaceOnUse">
        <stop stop-color="#7872ff" stop-opacity="0" />
        <stop offset=".58" stop-color="#7263ff" stop-opacity=".75" />
        <stop offset="1" stop-color="#d5d4ff" />
      </linearGradient>
      <linearGradient id="shine" x1="389" y1="253" x2="525" y2="389" gradientUnits="userSpaceOnUse">
        <stop stop-color="white" stop-opacity=".56" />
        <stop offset=".74" stop-color="#a0a7ff" stop-opacity="0" />
      </linearGradient>
      <radialGradient id="spark">
        <stop stop-color="white" />
        <stop offset=".14" stop-color="#e6e5ff" />
        <stop offset=".45" stop-color="#9793ff" stop-opacity=".53" />
        <stop offset="1" stop-color="#6967ff" stop-opacity="0" />
      </radialGradient>
      <filter x="-50%" y="-50%" width="200%" height="200%" id="blur">
        <feGaussianBlur stdDeviation="10" />
      </filter>
      <filter id="grain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".73" numOctaves="3" stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <clipPath id="sheet"><path d="M145 242 617 91 504 444 406 367 319 420 305 296Z" /></clipPath>
      <pattern id="lattice" patternUnits="userSpaceOnUse" width="46" height="46">
        <path d="M46 0H0V46" stroke="#a7a9ff" stroke-opacity=".22" />
        <circle r="1.3" fill="#9fa7ff" opacity=".45" />
      </pattern>
      <radialGradient id="mask">
        <stop offset=".3" stop-color="white" />
        <stop offset="1" stop-color="black" />
      </radialGradient>
      <mask id="field"><ellipse cx="424" cy="275" rx="405" ry="296" fill="url(#mask)" /></mask>
      <g id="plus"><path d="M-5 0H5M0-5V5" stroke="currentColor" stroke-width="1.2" /></g>
      <g id="star">
        <circle r="17" fill="url(#spark)" />
        <path d="M-13 0 0-1 13 0 0 1ZM0-13 1 0 0 13-1 0Z" fill="#f6f5ff" />
      </g>
    </defs>
    <ellipse cx="402" cy="283" rx="382" ry="289" fill="url(#aura)" />
    <g mask="url(#field)">
      <rect width="760" height="580" fill="url(#lattice)" opacity=".68" />
      <g stroke="#aaa7ff" opacity=".3" stroke-width=".9">
        <ellipse
          cx="396"
          cy="288"
          rx="331"
          ry="149"
          transform="rotate(-24 396 288)"
          stroke-dasharray="4 6"
        />
        <ellipse
          cx="396"
          cy="288"
          rx="367"
          ry="185"
          transform="rotate(-24 396 288)"
          opacity=".65"
        />
        <path d="m-12 291 746-238M614 90 478 544M320 418 693 76" stroke-dasharray="2 7" />
        <path d="M46 92H731M46 444H740M145 34V510M617 20V530" opacity=".53" />
      </g>
    </g>
    <g color="#948eff" opacity=".66">
      <use href="#plus" x="145" y="92" />
      <use href="#plus" x="617" y="444" />
      <use href="#plus" x="92" y="322" />
      <use href="#plus" x="690" y="230" />
      <use href="#plus" x="368" y="506" />
    </g>
    <g stroke="url(#streak)" stroke-linecap="round">
      <path d="M-8 525C165 460 255 353 374 277" stroke-width="14" filter="url(#blur)" />
      <path d="M-8 525C165 460 255 353 374 277" stroke-width="1.6" />
      <path d="M48 563C152 511 291 375 374 280M-15 471C110 424 219 357 338 285" opacity=".7" />
      <path
        d="m0 472 280-163M96 567 359 346M110 467l178-134M146 535l147-131"
        stroke-dasharray="47 11 4 30 90 30"
        opacity=".74"
      />
    </g>
    <g class="aircraft" stroke-linejoin="round">
      <path
        d="M144 247 618 90 506 448 405 368 318 423 305 296Z"
        fill="#695afa"
        opacity=".52"
        filter="url(#blur)"
      />
      <path
        d="M145 242 617 91 504 444 406 367 319 420 305 296Z"
        fill="#4032ad"
        stroke="url(#rim)"
        stroke-width="1.4"
      />
      <path d="m319 420 35-96 263-233-207 274Z" fill="url(#back)" stroke="#a19afb" />
      <path d="M305 296 617 91 357 324 319 420Z" fill="url(#fold)" stroke="#9795ff" />
      <path d="M145 242 617 91 305 296Z" fill="url(#wing)" stroke="#e0e4ff" stroke-width="1.2" />
      <path d="M145 242 617 91 269 270Z" fill="#f6f9ff" opacity=".21" />
      <path d="M357 324 617 91 504 444Z" fill="url(#side)" stroke="url(#rim)" stroke-width="1.2" />
      <path d="m357 324 260-233-147 271Z" fill="url(#shine)" />
      <path d="m357 324 260-233-117 344Z" fill="url(#shine)" opacity=".24" />
      <path
        d="m357 324 260-233-108 331-5 22"
        stroke="#fcfdff"
        stroke-opacity=".64"
        stroke-width="1.2"
      />
      <path
        d="m305 296 312-205-260 233-38 96"
        stroke="#eeecff"
        stroke-opacity=".85"
        stroke-width="1.5"
      />
      <rect
        width="660"
        height="475"
        clip-path="url(#sheet)"
        filter="url(#grain)"
        style="mix-blend-mode: soft-light"
        opacity=".58"
      />
      <use href="#star" x="617" y="91" />
      <use href="#star" x="356" y="324" opacity=".73" />
    </g>
    <path d="M118 408C206 536 653 308 694 182" stroke="#b6b2ff" stroke-width=".85" opacity=".48" />
    <g class="sparks">
      <use href="#star" x="226" y="381" />
      <use href="#star" transform="translate(526 329) scale(.76)" />
      <use href="#star" transform="translate(209 139) scale(.58)" />
      <use href="#star" transform="translate(648 268) scale(.48)" />
    </g>
    <g fill="#ada8ff">
      <circle cx="118" cy="408" r="2.4" />
      <circle cx="694" cy="182" r="2" />
      <circle cx="466" cy="79" r="2.5" />
      <circle cx="250" cy="478" r="1.8" />
      <circle cx="66" cy="277" r="1.3" />
    </g>
  </svg>
</template>
