<template>
  <div>
    <nav flex justify-center items-center gap-6 py-4 border-b="~ gray-200 dark:gray-700">
      <NuxtLink to="/pokemon" font-semibold hover:text-teal-500 transition-colors>
        Pokemon
      </NuxtLink>
      <NuxtLink to="/pokedex" font-semibold hover:text-teal-500 transition-colors>
        My Pokedex
      </NuxtLink>
      <DarkToggle />
    </nav>
    <main px-10 py-10 text-center>
      <slot />
    </main>
  </div>
</template>
