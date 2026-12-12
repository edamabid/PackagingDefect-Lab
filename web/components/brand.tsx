import Link from "next/link"

/** The project's name and logo, top left; on inner pages it leads back to the home page. */
export function Brand({ back = false }: { back?: boolean }) {
  return (
    <Link
      href="/"
      aria-label={back ? "Retour à l’accueil" : "PackagingDefect Lab, accueil"}
      className="group/brand absolute top-5 left-5 z-20 flex items-center gap-3 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-pd-accent lg:top-7 lg:left-8"
    >
      <span className="grid size-9 place-items-center rounded-xl bg-pd-card/85 text-pd-accent shadow-sm backdrop-blur">
        <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" aria-hidden="true" className="h-5 w-6">
          <rect x="4" y="6" width="56" height="36" rx="7" />
          <circle cx="20" cy="24" r="5" />
          <circle cx="44" cy="24" r="5" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block font-heading text-[17px] font-bold text-pd-ink">PackagingDefect Lab</span>
        {back ? (
          <span className="block text-[13px] text-pd-muted group-hover/brand:text-pd-accent">← Retour à l’accueil</span>
        ) : (
          <span className="hidden text-[13px] text-pd-muted sm:block">Inspection visuelle des emballages pharmaceutiques</span>
        )}
      </span>
    </Link>
  )
}
