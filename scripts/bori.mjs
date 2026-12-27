// Contornos conferidos na prancha original (1536 × 1024). Coordenadas em pixels.
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";

const poses = {
  welcome: [
    255,
    12,
    486,
    648,
    `M354 151
    C287 98 381 -13 460 61 Q479 53 503 50 Q495 -7 550 36 Q610 -5 607 52
    Q678 50 638 88 L651 101 C737 79 766 188 698 221
    C728 352 734 393 620 407 Q715 458 637 521 Q639 548 601 561
    L603 578 Q613 584 609 602 Q651 629 624 651 Q600 656 513 650
    Q499 648 500 621 Q490 612 499 596 L495 570 L485 596 Q490 612 477 621
    Q477 651 460 651 Q411 657 360 652 Q335 646 363 606 Q359 584 370 577
    L376 554 Q329 538 375 457 C262 492 226 364 307 323 L314 317
    C253 257 331 195 354 151Z`,
  ],
  ready: [
    810,
    693,
    270,
    306,
    `M858 777 C815 735 873 690 913 725
    L934 718 Q930 694 957 709 Q980 685 986 713 Q1013 709 1003 729 L1016 739
    C1060 720 1087 777 1050 799 Q1090 890 1010 892
    Q1039 898 1039 927 C1088 918 1070 1001 1021 993 L990 984 L904 984
    Q850 1007 831 976 Q803 937 845 929 Q834 907 871 879 Q798 858 858 777Z`,
  ],
  thinking: [
    762,
    54,
    244,
    252,
    `M849 96 C847 61 895 56 907 90 L918 83 Q928 78 935 104 L949 118
    C993 95 1024 166 970 180 Q981 254 921 261 Q938 287 917 300
    L824 296 Q791 312 782 283 Q777 256 808 235 Q737 190 795 134 Q822 104 849 96Z
    M783 71 C789 52 820 58 816 76 Q815 82 807 85 Q807 96 799 93 Q792 84 805 79 C817 68 795 62 792 73 Q786 81 783 75Z
    M798 103a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z`,
  ],
  working: [
    996,
    62,
    246,
    249,
    `M1051 138 C1015 101 1072 53 1102 93 L1124 88
    Q1122 61 1144 76 Q1168 55 1169 84 Q1193 78 1180 101 L1187 107
    C1226 81 1259 143 1216 162 Q1250 233 1186 249 Q1225 279 1209 300
    Q1165 309 1031 304 Q1026 304 1025 299 L1011 241 Q1010 228 1021 230 L1067 232
    Q999 204 1051 138Z M1011 204q0-5 4-2l5 9q1 5-3 2Z M1003 216q-1-4 3-3l7 5q1 4-3 3Z`,
  ],
  done: [
    1258,
    26,
    256,
    284,
    `M1315 125 C1299 94 1334 64 1361 88 L1380 83
    Q1375 61 1400 75 Q1423 56 1425 83 Q1456 83 1439 100 L1451 111
    C1496 86 1530 157 1480 170 L1482 183 Q1502 178 1505 210 Q1504 222 1490 226
    Q1485 242 1429 268 L1431 302 Q1430 307 1411 304 L1299 295 Q1290 294 1317 243
    Q1283 210 1274 181 L1275 170 Q1252 148 1282 131 Q1299 122 1309 137Z
    M1320 37q0-6 11-5l3 3 2 29q-4 8-11 1Z M1281 62q2-9 9-9l21 23q-1 6-7 6Z M1274 90l24 4q3 6-4 8l-20-3Z`,
  ],
  attention: [
    1007,
    356,
    243,
    263,
    `M1045 429 C1001 387 1068 332 1110 386 L1132 385
    Q1134 364 1154 382 Q1184 366 1182 397 Q1209 401 1194 414 L1199 418
    C1244 401 1268 466 1221 482 Q1255 572 1170 569 Q1203 590 1171 614
    L1029 612 Q1033 597 1050 584 Q1013 588 1048 530 Q976 493 1045 429Z`,
  ],
  error: [
    743,
    370,
    251,
    248,
    `M795 424 C778 384 829 361 857 394 L877 393 Q880 370 900 391
    Q931 376 925 404 Q953 405 937 420 L944 429 C989 411 1013 477 964 493
    Q981 571 904 573 Q919 593 922 612 L781 612 L785 602 Q748 585 794 542
    Q704 497 795 424Z`,
  ],
};

const dir = new URL("../src/assets/branding/", import.meta.url);
const source = await readFile(
  new URL("../public/branding/borax-mascote-referencia.png", import.meta.url),
);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const images = await page.evaluate(
    async ({ poses, data }) => {
      const sheet = new Image();
      sheet.src = "data:image/png;base64," + data;
      await sheet.decode();
      if (sheet.width !== 1536 || sheet.height !== 1024)
        throw Error("Prancha incompatível");
      return Object.entries(poses).map(
        ([name, [x, y, width, height, path]]) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.translate(-x, -y);
          ctx.clip(new Path2D(path));
          ctx.drawImage(sheet, 0, 0);
          // WebP com qualidade 90: a transparência é preservada e o
          // arquivo fica cerca de 6 vezes menor que o PNG.
          return [name, canvas.toDataURL("image/webp", 0.9).split(",")[1]];
        },
      );
    },
    { poses, data: source.toString("base64") },
  );
  for (const [pose, webp] of images) {
    await writeFile(
      new URL(`bori-${pose}.webp`, dir),
      Buffer.from(webp, "base64"),
    );
  }
} finally {
  await browser.close();
}
