export function Valley() {
  return (
    <svg className="valley" viewBox="0 0 640 158" aria-hidden="true">
      <defs>
        <linearGradient id="twilight" x2="0" y2="1">
          <stop stopColor="#242039" />
          <stop offset="1" stopColor="#7663a4" />
        </linearGradient>
      </defs>
      <rect width="640" height="158" fill="url(#twilight)" />
      <g fill="none" stroke="#cbbefa" strokeWidth=".7" opacity=".45">
        <circle cx="402" cy="78" r="56" />
        <circle cx="402" cy="78" r="79" strokeDasharray="2 5" />
        <path d="M180 128 402 22 544 89M402 0V158" />
      </g>
      <circle cx="402" cy="78" r="38" fill="#d6c8ff" />
      <g fill="#dcd4ff">
        {[
          [32, 44],
          [86, 18],
          [145, 35],
          [212, 61],
          [279, 18],
          [320, 52],
          [381, 11],
          [486, 38],
          [542, 21],
          [612, 53],
          [232, 26],
          [402, 22],
          [72, 54],
          [160, 64],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 4 === 3 ? 2 : 1} />
        ))}
        <path d="m182 13 1 6 6 1-6 1-1 6-1-6-6-1 6-1Zm340 29 1 4 4 1-4 1-1 4-1-4-4-1 4-1Z" />
      </g>
      <path
        fill="#8d7ec0"
        d="M0 109 97 68 173 112 271 60 340 98 382 76 422 93 520 55 640 90V158H0Z"
      />
      <path fill="#aba0de" d="m271 60 69 38-107 22Zm111 16 40 17-78 31Z" />
      <path
        fill="#564786"
        d="M0 80 81 47 184 110 249 88 358 137 483 42 571 102 640 59V158H0Z"
      />
      <path
        fill="#8874c8"
        d="M81 47 184 110 136 98ZM249 88 358 137 214 121ZM483 42 571 102 458 137Z"
      />
      <path fill="#b7a5ee" d="M483 42 458 137 423 110Z" />
      <path fill="#64b9d4" d="M483 42 423 110 358 137Z" />
      <path
        fill="#39335f"
        d="M0 64 134 110 198 104 322 142 409 115 454 130 581 63 640 85V158H0Z"
      />
      <path
        fill="#6554a1"
        d="M581 63 518 138 454 130ZM198 104 322 142 244 151Z"
      />
      <path fill="#437795" d="M0 64 134 110 76 105Z" />
      <path
        fill="#242139"
        d="M0 84 100 119 178 122 268 156 403 129 460 141 640 86V158H0Z"
      />
      <path fill="#403762" d="m0 84 100 35 59 39H99ZM640 86 527 158H404Z" />
      <path fill="#191827" d="M0 113 114 158H0Zm640-3v48H497Z" />
    </svg>
  );
}
