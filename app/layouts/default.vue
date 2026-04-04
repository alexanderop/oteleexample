<template>
  <div>
    <nav py-4 flex gap-6 items-center justify-center border-b="~ gray-200 dark:gray-700">
      <NuxtLink to="/pokemon" font-semibold transition-colors hover:text-teal-500>
        Pokemon
      </NuxtLink>
      <NuxtLink to="/pokedex" font-semibold transition-colors hover:text-teal-500>
        My Pokedex
      </NuxtLink>
      <NuxtLink to="/team" font-semibold transition-colors hover:text-teal-500>
        Team
      </NuxtLink>
      <DarkToggle />
    </nav>
    <main px-10 py-10 text-center>
      <slot />
    </main>
  </div>
</template>
