import Image from "next/image";
import type { ReactNode } from "react";

/** The supplied Solver Academy logo, cropped to its artwork. Size it with CSS through `className`. */
export function BrandLogo({ className }: { className: string }) {
  return (
    <Image
      className={`brand-logo ${className}`}
      src="/brand/solver-academy-logo.png"
      alt="Solver Academy"
      width={928}
      height={278}
      loading="eager"
      unoptimized
    />
  );
}

// One hemisphere of connected nodes; the second is its mirror image across a fine central divide.
const nodes: Array<[number, number]> = [
  [186, 34], [132, 52], [176, 96], [92, 98], [140, 138], [60, 160], [112, 188],
  [180, 176], [48, 230], [104, 250], [164, 232], [76, 302], [138, 312], [182, 286],
];
const links: Array<[number, number]> = [
  [0, 1], [0, 2], [1, 3], [1, 2], [2, 4], [3, 4], [3, 5], [4, 6], [4, 7], [5, 6],
  [5, 8], [6, 9], [6, 10], [7, 10], [8, 9], [8, 11], [9, 12], [10, 13], [11, 12], [12, 13],
];

/** Decorative neural line work. Its colour comes from the surrounding `color`. */
export function NeuralLines({ className = "" }: { className?: string }) {
  const hemisphere = (
    <>
      {links.map(([from, to]) => (
        <path key={`${from}-${to}`} d={`M${nodes[from][0]} ${nodes[from][1]}L${nodes[to][0]} ${nodes[to][1]}`} />
      ))}
      {nodes.map(([x, y], index) => <circle key={index} cx={x} cy={y} r={index % 3 === 0 ? 5 : 3} />)}
    </>
  );
  return (
    <svg className={`neural-lines ${className}`} viewBox="0 0 400 350" aria-hidden="true" focusable="false">
      <g>{hemisphere}</g>
      <g transform="translate(400 0) scale(-1 1)">{hemisphere}</g>
      <path className="neural-divide" d="M200 14V336" />
    </svg>
  );
}

/** The frame shared by sign-in, recovery, password and access-request screens. */
export function AuthShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="auth-page">
      <section className="auth-stage">
        <NeuralLines className="auth-stage-art" />
        <div className="auth-stage-content">
          <BrandLogo className="auth-logo" />
          <p className="auth-stage-title">Points &amp; Performance Hub</p>
          <p className="auth-stage-text">Where problem solving, learning and analytical thinking become visible progress.</p>
        </div>
      </section>
      <div className="auth-panel">
        <section className={`auth-card${wide ? " setup-card" : ""}`}>{children}</section>
      </div>
    </main>
  );
}
