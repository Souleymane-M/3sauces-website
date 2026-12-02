/** Plan d'accès affiché en bas du site : le restaurant se trouve sur la route entre le rond-point d'Iloni et Chirongui, près de l'école primaire. */
export function PlanAcces() {
  return (
    <section className="mx-auto mt-8 max-w-sm text-center" aria-labelledby="titre-plan-acces">
      <h2 id="titre-plan-acces" className="text-base font-extrabold text-gray-900">
        Où nous trouver
      </h2>
      <p className="mt-1 text-sm text-gray-800">Iloni – Dembéni, en face du collège et de l&apos;école primaire d&apos;Iloni</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/plan-acces-3sauces.webp"
        width={1000}
        height={1000}
        loading="lazy"
        alt="Plan d'accès : depuis le rond-point d'Iloni, prendre la route vers Chirongui : terrain de foot, collège, pont, puis 3 Sauces à côté de l'école primaire. L'université est à l'est du rond-point, Mamoudzou au sud."
        className="mx-auto mt-3 h-auto w-full max-w-[340px] rounded-2xl shadow-md"
      />
    </section>
  );
}
