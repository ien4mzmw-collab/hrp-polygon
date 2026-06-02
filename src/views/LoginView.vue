<script setup lang="ts">
import { computed, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { requestLogin } from '../api/auth'
import { useRememberCredentials } from '../composables/useRememberCredentials'
import { API_SUCCESS_CODE } from '../constants/api'
import { STORAGE_TOKEN_KEY } from '../constants/storage'
import DefaultLayout from '../layouts/DefaultLayout.vue'

const router = useRouter()
const { form, persistCredentials } = useRememberCredentials()

const ui = reactive({
  loading: false,
  error: '',
  success: '',
})

const canSubmit = computed(() => form.email.trim() !== '' && form.password.trim() !== '')

const handleLogin = async () => {
  ui.error = ''
  ui.success = ''

  if (!canSubmit.value) {
    ui.error = 'Please enter email and password.'
    return
  }

  ui.loading = true
  try {
    const response = await requestLogin({
      email: form.email.trim(),
      password: form.password,
    })

    if (response.code !== API_SUCCESS_CODE || !response.result?.accessToken) {
      ui.error = response.msg || 'Login failed.'
      return
    }

    localStorage.setItem(STORAGE_TOKEN_KEY, response.result.accessToken)
    persistCredentials()
    await router.push({ name: 'projects' })
  } catch (error) {
    ui.error = error instanceof Error ? error.message : 'Request failed.'
  } finally {
    ui.loading = false
  }
}
</script>

<template>
  <DefaultLayout centered>
    <section
      class="w-full max-w-md rounded-2xl border border-blue-100 bg-white p-5 shadow-[0_12px_30px_rgba(37,99,235,0.12)] sm:p-8"
    >
      <p class="m-0 mb-6 text-base font-semibold tracking-[0.18em] text-blue-500 uppercase">USER LOGIN</p>

      <form class="flex flex-col gap-4" @submit.prevent="handleLogin">
        <label class="flex flex-col gap-2 text-sm text-blue-900">
          <span class="font-medium">Email</span>
          <input
            id="txtEmail"
            v-model="form.email"
            type="email"
            name="email"
            autocomplete="on"
            placeholder="Email"
            :disabled="ui.loading"
            class="h-11 w-full rounded-lg border border-blue-200 bg-white px-3 text-blue-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-50"
          />
        </label>

        <label class="flex flex-col gap-2 text-sm text-blue-900">
          <span class="font-medium">Password</span>
          <input
            id="txtPassword"
            v-model="form.password"
            type="password"
            name="password"
            placeholder="Password"
            :disabled="ui.loading"
            class="h-11 w-full rounded-lg border border-blue-200 bg-white px-3 text-blue-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-50"
          />
        </label>

        <label class="flex items-center gap-2 text-sm text-blue-700">
          <input
            v-model="form.rememberMe"
            type="checkbox"
            :disabled="ui.loading"
            class="h-4 w-4 rounded border-blue-300 text-blue-600 focus:ring-blue-500 disabled:cursor-not-allowed"
          />
          <span>Remember Me</span>
        </label>

        <p v-if="ui.error" class="m-0 text-sm text-red-500">{{ ui.error }}</p>
        <p v-if="ui.success" class="m-0 text-sm text-emerald-600">{{ ui.success }}</p>

        <button
          class="mt-1 h-11 w-full rounded-lg bg-blue-600 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
          type="submit"
          :disabled="ui.loading || !canSubmit"
        >
          {{ ui.loading ? 'Logging in...' : 'Login' }}
        </button>
      </form>
    </section>
  </DefaultLayout>
</template>
