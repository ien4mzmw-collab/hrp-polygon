<script setup lang="ts">
import { computed, onMounted, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { requestCompanyProjects } from '../api/projects'
import CompanyProjectGroup from '../components/project/CompanyProjectGroup.vue'
import { API_SUCCESS_CODE } from '../constants/api'
import { STORAGE_TOKEN_KEY } from '../constants/storage'
import type { CompanyProjects } from '../types/project'
import DefaultLayout from '../layouts/DefaultLayout.vue'

const router = useRouter()

const companyProjects = reactive({
  data: [] as CompanyProjects[],
})

const ui = reactive({
  loading: false,
  error: '',
})

const totalProjects = computed(() =>
  companyProjects.data.reduce((total, company) => total + company.projects.length, 0),
)

const loadCompanyProjects = async () => {
  ui.loading = true
  ui.error = ''
  try {
    const response = await requestCompanyProjects()
    if (response.code !== API_SUCCESS_CODE) {
      ui.error = response.msg || 'Failed to load projects.'
      return
    }
    companyProjects.data = response.result ?? []
  } catch (error) {
    ui.error = error instanceof Error ? error.message : 'Failed to load projects.'
  } finally {
    ui.loading = false
  }
}

const handleLogout = async () => {
  localStorage.removeItem(STORAGE_TOKEN_KEY)
  companyProjects.data = []
  await router.push({ name: 'login' })
}

onMounted(() => {
  void loadCompanyProjects()
})
</script>

<template>
  <DefaultLayout>
    <section
      class="mx-auto flex w-full max-w-6xl flex-col gap-5 rounded-2xl border border-blue-100 bg-white p-4 shadow-[0_12px_30px_rgba(37,99,235,0.12)] sm:p-6"
    >
      <header
        class="flex flex-col gap-3 border-b border-blue-100 pb-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p class="m-0 text-base font-semibold tracking-[0.18em] text-blue-500 uppercase">
            Project Selection
          </p>
          <p class="m-0 mt-1 text-sm text-blue-900">
            {{ totalProjects }} project<span v-if="totalProjects !== 1">s</span> in
            {{ companyProjects.data.length }}
            compan<span v-if="companyProjects.data.length === 1">y</span><span v-else>ies</span>
          </p>
        </div>
        <div class="flex gap-2">
          <button
            class="h-10 rounded-lg border border-blue-200 px-4 text-sm font-medium text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-70"
            type="button"
            :disabled="ui.loading"
            @click="loadCompanyProjects"
          >
            {{ ui.loading ? 'Refreshing...' : 'Refresh' }}
          </button>
          <button
            class="h-10 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
            type="button"
            @click="handleLogout"
          >
            Logout
          </button>
        </div>
      </header>

      <p v-if="ui.error" class="m-0 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{{ ui.error }}</p>

      <p v-if="ui.loading" class="m-0 text-sm text-blue-600">Loading projects...</p>

      <div v-if="!ui.loading" class="flex flex-col gap-4">
        <CompanyProjectGroup
          v-for="company in companyProjects.data"
          :key="company.companyId"
          :company="company"
        />

        <p v-if="!companyProjects.data.length" class="m-0 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-700">
          No projects found for this account.
        </p>
      </div>
    </section>
  </DefaultLayout>
</template>
