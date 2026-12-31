'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const LINKS = [
  {
    href: '/founders',
    label: 'All founders',
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
      </>
    ),
  },
  {
    href: '/candidates',
    label: 'Candidates',
    icon: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),
  },
]

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`)

/** The sidebar links, with the current section marked for sight and for screen readers. */
export function SideNav() {
  const path = usePathname() ?? ''
  return (
    <nav aria-label="Sections" className="px-4 flex flex-col gap-1 text-[15px]">
      {LINKS.map((l) => {
        const active = isActive(path, l.href)
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-full px-4 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
              active ? 'bg-white/10 font-medium' : 'text-white/75 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {l.icon}
            </svg>
            {l.label}
          </Link>
        )
      })}
    </nav>
  )
}

/** On a phone the sidebar is hidden: the same sections as a bar across the top. */
export function TopNav() {
  const path = usePathname() ?? ''
  return (
    <header className="md:hidden sticky top-0 z-20 bg-brand text-brand-fg">
      <div className="flex items-center justify-between gap-3 px-4 h-14">
        <Link href="/founders" className="font-display text-xl font-semibold tracking-tight">
          Shuru Kar
        </Link>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="rounded-full px-3 py-1.5 text-sm text-white/80 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            Sign out
          </button>
        </form>
      </div>
      <nav aria-label="Sections" className="flex gap-1 px-3 pb-2">
        {LINKS.map((l) => {
          const active = isActive(path, l.href)
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? 'page' : undefined}
              className={`flex-1 text-center rounded-full px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                active ? 'bg-white/15 font-medium' : 'text-white/75 hover:text-white'
              }`}
            >
              {l.label}
            </Link>
          )
        })}
      </nav>
    </header>
  )
}
