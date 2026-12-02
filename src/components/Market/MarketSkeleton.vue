<template>
  <!-- 与最终布局同样的外框、列和行高，加载完成时不跳动 -->
  <div v-if="kind === 'orders'" class="sk-orders" aria-busy="true">
    <section v-for="side in 2" :key="side" class="sk-side">
      <div class="sk-title"><n-skeleton text style="width: 7rem" /></div>
      <div class="sk-scroll">
        <table class="sk-table">
          <colgroup>
            <col style="width: 120px" />
            <col style="width: 110px" />
            <col />
            <col class="opt" style="width: 96px" />
            <col class="opt" style="width: 96px" />
            <col style="width: 110px" />
          </colgroup>
          <thead>
            <tr>
              <th v-for="col in 6" :key="col" :class="{ opt: col === 4 || col === 5 }">
                <n-skeleton text style="width: 60%" />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in ROWS" :key="row">
              <td v-for="col in 6" :key="col" :class="{ opt: col === 4 || col === 5 }">
                <n-skeleton text :style="{ width: col === 3 ? '75%' : '55%' }" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>

  <div v-else class="sk-analysis" aria-busy="true">
    <n-skeleton text style="width: 60%" />
    <n-skeleton text style="width: 80%" />
    <div class="sk-cards">
      <div v-for="card in 2" :key="card" class="sk-card">
        <n-skeleton text style="width: 4rem" />
        <div v-for="row in 5" :key="row" class="sk-card-row">
          <n-skeleton text style="width: 35%" />
          <n-skeleton text style="width: 25%" />
        </div>
      </div>
    </div>
    <div class="sk-frame">
      <n-skeleton text style="width: 10rem" />
      <div class="sk-stats">
        <div v-for="item in 5" :key="item" class="sk-stat">
          <n-skeleton text style="width: 50%" />
          <n-skeleton text style="width: 70%" />
        </div>
      </div>
      <div class="sk-tabs">
        <n-skeleton text v-for="tab in 3" :key="tab" style="width: 5rem" />
      </div>
      <n-skeleton class="sk-chart" />
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ kind: 'orders' | 'analysis' }>();

const ROWS = 8;
</script>

<style scoped>
.sk-orders,
.sk-analysis {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  min-width: 0;
}

.sk-analysis {
  gap: var(--s5);
}

.sk-title {
  margin-bottom: var(--s3);
  height: 1.6em;
}

.sk-scroll {
  overflow-x: auto;
  border: 1px solid var(--line-soft);
}

.sk-table {
  width: 100%;
  min-width: 700px;
  table-layout: fixed;
  border-collapse: collapse;
}

.sk-table th,
.sk-table td {
  height: 31px;
  padding: var(--s2) var(--s4);
  border-bottom: 1px solid var(--line-soft);
}

.sk-table th {
  background: var(--panel-sub);
}

.sk-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--s5);
}

.sk-card {
  padding: var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
}

.sk-card-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--s4);
  height: 2.2em;
  border-top: 1px solid var(--line-soft);
}

.sk-frame {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.sk-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: var(--s4);
}

.sk-stat {
  padding: var(--s3) var(--s5);
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
}

.sk-tabs {
  display: flex;
  gap: var(--s6);
}

.sk-chart {
  height: calc(340px + 96px);
  width: 100%;
}

@media (max-width: 640px) {
  .sk-table {
    min-width: 540px;
  }

  .sk-table .opt {
    display: none;
  }

  .sk-chart {
    height: calc(250px + 72px);
  }
}
</style>
