<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('br.kicker') }}</span>
      <h1>{{ $t('br.title') }}</h1>
    </header>

    <div class="panel-body br-body">
      <p class="br-note">{{ $t('br.intro') }}</p>

      <div class="br-input">
        <n-tabs :value="mode" type="line" size="small" @update:value="onModeChange">
          <n-tab name="kill">{{ $t('br.input.mode.kill') }}</n-tab>
          <n-tab name="system">{{ $t('br.input.mode.system') }}</n-tab>
          <n-tab name="campaign">{{ $t('br.input.mode.campaign') }}</n-tab>
        </n-tabs>
        <p v-if="mode === 'system'" class="br-note">{{ $t('br.input.systemModeHint') }}</p>
        <p v-if="mode === 'campaign'" class="br-note">{{ $t('br.input.campaignHint') }}</p>

        <div class="br-row">
          <div v-if="mode === 'kill'" class="br-grow br-kill-inputs">
            <label class="br-field">
              <span>{{ $t('br.input.kill') }}</span>
              <n-input
                v-model:value="killText"
                :placeholder="$t('br.input.killHint')"
                clearable
                @keyup.enter="run"
              />
            </label>
            <div class="br-extra-kills">
              <n-input
                v-model:value="extraKillText"
                size="small"
                :placeholder="$t('br.input.addKillHint')"
                @keyup.enter="addExtraKill"
              />
              <n-button size="small" :disabled="!extraKillText.trim()" @click="addExtraKill">
                {{ $t('br.input.addKill') }}
              </n-button>
              <span v-for="id in extraKills" :key="id" class="br-chip">
                <a
                  :href="`https://zkillboard.com/kill/${id}/`"
                  target="_blank"
                  rel="noopener noreferrer"
                  >{{ id }}</a
                >
                <button
                  type="button"
                  :title="$t('br.input.removeKill')"
                  @click="removeExtraKill(id)"
                >
                  ×
                </button>
              </span>
            </div>
          </div>
          <template v-else-if="mode === 'campaign'">
            <label class="br-field br-grow">
              <span>{{ $t('br.input.party') }}</span>
              <n-auto-complete
                v-model:value="partyText"
                :options="orgOptions(partyText)"
                :placeholder="$t('br.input.partyHint')"
                clearable
                :get-show="() => true"
                @keyup.enter="run"
              />
            </label>
            <label class="br-field br-grow">
              <span>{{ $t('br.input.opponent') }}</span>
              <n-auto-complete
                v-model:value="opponentText"
                :options="orgOptions(opponentText)"
                :placeholder="$t('br.input.opponentHint')"
                clearable
                :get-show="() => true"
                @keyup.enter="run"
              />
            </label>
            <label class="br-field">
              <span>{{ $t('br.input.range') }}</span>
              <n-date-picker
                v-model:value="rangeValue"
                type="datetimerange"
                clearable
                format="yyyy-MM-dd HH:mm 'UTC'"
              />
            </label>
          </template>
          <template v-else>
            <label class="br-field br-grow">
              <span>{{ $t('br.input.system') }}</span>
              <n-select
                v-model:value="systemIDs"
                multiple
                filterable
                remote
                clearable
                :loading="systemLoading"
                :options="systemOptions"
                :placeholder="$t('br.input.systemHint')"
                :clear-filter-after-select="false"
                @search="onSystemSearch"
              />
            </label>
            <label class="br-field">
              <span>{{ $t('br.input.range') }}</span>
              <n-date-picker
                v-model:value="rangeValue"
                type="datetimerange"
                clearable
                format="yyyy-MM-dd HH:mm 'UTC'"
              />
            </label>
          </template>
          <n-button type="primary" :loading="loading" @click="run">
            {{ loading ? $t('br.input.running') : $t('br.input.run') }}
          </n-button>
        </div>
        <p v-if="error" class="br-error" role="alert">{{ error }}</p>
        <BrProgress v-else-if="loading && progress" :info="progress" />
        <p v-else-if="loading" class="br-note">{{ $t('br.status.loading') }}</p>
        <p v-if="rangeNote && !loading" class="br-note">{{ rangeNote }}</p>
      </div>

      <template v-if="result">
        <div class="br-levels">
          <n-radio-group v-model:value="level" size="small" name="br-level">
            <n-radio-button value="engagement">{{ $t('br.level.engagement') }}</n-radio-button>
            <n-radio-button value="battle" :disabled="!seedEngagementId">
              {{ $t(rangeExpansion ? 'br.level.range' : 'br.level.battle') }}
            </n-radio-button>
          </n-radio-group>
          <label v-if="level === 'operation' && seedSides.length" class="br-our">
            <span>{{ $t('br.level.ourSide') }}</span>
            <select v-model="ourSideId">
              <option v-for="side in seedSides" :key="side.id" :value="side.id">
                {{ side.label }}
              </option>
            </select>
          </label>
          <HelpHint :label="$t('help.about')">{{
            $t(mode === 'kill' ? 'br.level.hintKill' : 'br.level.hintRange')
          }}</HelpHint>
        </div>
        <div v-if="sharedAt" class="br-snapshot" role="status">
          <span>{{ $t('br.save.viewing', { time: formatUtc(sharedAt * 1000) }) }}</span>
          <n-button size="small" @click="requery">{{ $t('br.save.openLive') }}</n-button>
        </div>
        <template v-if="expanding && !loading">
          <BrProgress v-if="progress" :info="progress" />
          <p v-else class="br-note">{{ $t('br.status.tracking') }}</p>
        </template>
        <div v-if="zkbBar && !loading && !(expanding && progress)" class="br-refill">
          <BrProgress
            :info="{ stage: 'zkb', done: zkbBar.done, total: zkbBar.total }"
            :stopped="zkbBar.stopped"
            :slow="zkbBar.slow"
          />
          <n-button v-if="zkbBar.stopped" size="small" @click="retryZkb">
            {{ $t('br.refill.retry') }}
          </n-button>
        </div>
        <p v-if="expandError" class="br-error" role="alert">{{ expandError }}</p>
        <p class="br-note">
          {{
            $t('br.results.window', {
              from: formatUtc(result.fromMs),
              to: formatUtc(result.toMs),
              system: systemName(searchedSystem),
            })
          }}
        </p>
        <div v-if="isolatedShown.length" class="br-callout" role="status">
          <n-icon class="br-callout-icon" :component="AlertTriangle" />
          <p>
            {{ $t('br.results.isolated', { count: isolatedShown.length }) }}
            <template v-if="internalIsolated">
              {{ $t('br.results.internalIsolated', { count: internalIsolated }) }}
            </template>
            {{ $t('br.results.isolatedHint') }}
          </p>
        </div>
        <section v-if="loneInternal" class="br-internal">
          <p>
            <span class="br-tag">{{ $t('br.internal.tag') }}</span>
            {{ $t('br.internal.note') }}
          </p>
          <div class="br-internal-kill">
            <a
              class="br-zk br-internal-kill"
              :href="zkillKillUrl(loneInternal.killmailID)"
              target="_blank"
              rel="noopener noreferrer"
            >
              <EveImage category="types" :id="loneInternal.victim.shipTypeID" :size="32" />
              <span class="num">{{ formatUtc(Date.parse(loneInternal.time)) }}</span>
              <span>{{ systemName(loneInternal.solarSystemID) }}</span>
              <span class="num">{{
                formatCompactPrice(loneInternal.zkb?.totalValue ?? loneInternal.iskValue)
              }}</span>
            </a>
            <router-link
              v-if="loneInternal.victim.characterID"
              class="br-zk"
              :to="intelEntityPath('character', loneInternal.victim.characterID)"
              >{{ nameOf(loneInternal.victim.characterID) }}</router-link
            >
            <router-link
              v-if="loneInternal.victim.allianceID"
              class="br-zk"
              :to="intelEntityPath('alliance', loneInternal.victim.allianceID)"
              >{{ nameOf(loneInternal.victim.allianceID) }}</router-link
            >
            <router-link
              v-else-if="loneInternal.victim.corporationID"
              class="br-zk"
              :to="intelEntityPath('corporation', loneInternal.victim.corporationID)"
              >{{ nameOf(loneInternal.victim.corporationID) }}</router-link
            >
          </div>
        </section>
        <p v-else-if="!units.length && !expanding" class="br-note">{{ $t('br.results.none') }}</p>

        <div v-else-if="units.length" class="br-layout">
          <aside class="br-list" :aria-label="$t('br.results.title')">
            <h2>{{ $t(`br.level.${level}`) }}</h2>
            <n-button
              v-if="level === 'battle' && !rangeExpansion && checked.size >= 2"
              size="small"
              type="primary"
              @click="mergeChecked"
            >
              {{ $t('br.similar.mergeSelected', { count: checked.size }) }}
            </n-button>
            <template v-for="entry in units" :key="entry.unit.id">
              <div class="br-item-row">
                <input
                  v-if="
                    level === 'battle' &&
                    !rangeExpansion &&
                    units.length > 1 &&
                    !isNpcOnly(entry.unit.kills)
                  "
                  type="checkbox"
                  class="br-pick"
                  :checked="isChecked(entry.unit.id)"
                  :aria-label="$t('br.similar.select')"
                  @change="toggleChecked(entry.unit.id)"
                />
                <div class="br-item-col">
                  <button
                    type="button"
                    class="br-item"
                    :class="{ 'is-active': entry.unit.id === selectedId }"
                    @click="selectedId = entry.unit.id"
                  >
                    <span class="num">{{ formatUtc(Date.parse(entry.unit.startedAt)) }}</span>
                    <span>{{ systemList(entry.unit.systems) }}</span>
                    <span class="br-muted">
                      {{
                        $t('br.results.item', {
                          kills: entry.unit.kills.length,
                          isk: formatCompactPrice(entry.isk),
                        })
                      }}
                      <EstimateTag v-if="entry.estimated" total />
                    </span>
                    <span v-if="entry.unit.merged" class="br-tag">{{
                      $t('br.similar.merged', { count: entry.unit.merged.length })
                    }}</span>
                  </button>
                </div>
              </div>
            </template>
          </aside>

          <div v-if="current" class="br-detail">
            <header class="br-head">
              <div>
                <h2>
                  <template v-for="(systemID, i) in current.unit.systems" :key="systemID">
                    <template v-if="i">{{ ' → ' }}</template>
                    <LocationLink star-map :name="systemName(systemID)" :system-id="systemID" />
                  </template>{{ ' ' }}
                  <span v-if="current.unit.internal" class="br-tag br-one-sided">{{
                    $t('br.detail.internal')
                  }}</span>
                  <span v-if="current.analysis.oneSided" class="br-tag br-one-sided">{{
                    $t('br.detail.oneSided')
                  }}</span>
                </h2>
                <p class="br-note">
                  {{
                    $t('br.detail.span', {
                      start: formatUtc(Date.parse(current.unit.startedAt)),
                      end: formatUtc(Date.parse(current.unit.endedAt)),
                      system: systemList(current.unit.systems),
                    })
                  }}
                  ·
                  {{ $t('br.head.duration', { minutes: durationMinutes }) }}
                  <template v-if="currentNear">
                    ·
                    <i18n-t keypath="br.children.near" scope="global">
                      <template #name>
                        <LocationLink
                          :name="currentNear.name"
                          :location-id="currentNear.id"
                          :system-id="current.unit.systems[0]"
                        />
                      </template>
                    </i18n-t>
                  </template>
                </p>
              </div>
              <div class="br-head-totals">
                <span
                  >{{
                    $t('br.head.totalLost', { isk: formatCompactPrice(current.analysis.iskTotal) })
                  }}<EstimateTag v-if="current.analysis.iskEstimated" total
                /></span>
                <span>{{ $t('br.head.pilots', { count: totalPilots }) }}</span>
                <span>{{ $t('br.head.kills', { count: current.unit.kills.length }) }}</span>
                <template
                  v-if="level === 'battle' && !rangeExpansion && !isNpcOnly(current.unit.kills)"
                >
                  <n-button
                    v-if="current.unit.merged"
                    size="small"
                    @click="restoreUnit(current.unit)"
                  >
                    {{ $t('br.similar.split') }}
                  </n-button>
                  <n-button
                    v-else-if="current.unit.splitFrom !== undefined"
                    size="small"
                    @click="restoreUnit(current.unit)"
                  >
                    {{ $t('br.similar.restore') }}
                  </n-button>
                  <n-button
                    v-else-if="(current.unit.children?.length ?? 0) > 1"
                    size="small"
                    @click="splitUnit(current.unit)"
                  >
                    {{ $t('br.similar.splitToEngagements') }}
                  </n-button>
                </template>
                <n-button size="small" :loading="sharing" @click="copyShare">
                  {{ $t('br.share.copy') }}
                </n-button>
                <span v-if="shareStatus" class="br-note" role="status">{{ shareStatus }}</span>
                <n-button size="small" type="primary" :loading="saving" @click="save">
                  {{ $t('br.save.button') }}
                </n-button>
                <span v-if="saveStatus" class="br-note" role="status">{{ saveStatus }}</span>
                <span v-if="saveError" class="br-error" role="alert">{{ saveError }}</span>
              </div>
            </header>

            <section
              v-if="operationList.report"
              class="br-oplist"
              :class="{ 'br-callout': operationList.rows.length }"
            >
              <header class="br-oplist-head">
                <div>
                  <h3>
                    {{ $t('br.opList.title', { count: operationList.rows.length }) }}
                    <HelpHint :label="$t('help.about')">{{ $t('br.opList.hint') }}</HelpHint>
                  </h3>
                </div>
                <n-button
                  v-if="operationList.rows.length"
                  size="small"
                  class="br-oplist-all"
                  @click="addRows(operationList.rows)"
                >
                  {{ $t('br.opList.addAll') }}
                </n-button>
              </header>
              <p v-if="operationList.loading" class="br-note" role="status">
                {{ $t('br.opList.loading') }}
              </p>
              <p v-else-if="operationList.error" class="br-error" role="alert">
                {{ $t('br.opList.error', { message: operationList.error }) }}
              </p>
              <p v-else-if="!operationList.rows.length" class="br-note">
                {{ $t('br.opList.none') }}
              </p>
              <ul v-else>
                <li v-for="row in operationList.rows" :key="row.battle.id" class="br-oplist-row">
                  <button type="button" class="br-oplist-main" @click="selectRow(row)">
                    <span class="num">{{ formatUtc(Date.parse(row.battle.startedAt)) }}</span>
                    <span>{{ systemList(row.battle.systems) }}</span>
                    <span v-if="row.opponents.length">
                      {{
                        $t('br.opList.versus', {
                          name: row.opponents.slice(0, 2).map(partyName).join(', '),
                        })
                      }}
                    </span>
                    <span class="br-muted">
                      {{ $t('br.opList.kills', { count: row.battle.kills.length }) }}
                    </span>
                    <span class="br-muted">
                      {{
                        $t('br.opList.returned', {
                          side: sideLabel(row.reportSideId),
                          count: row.returned,
                        })
                      }}
                    </span>
                  </button>
                  <n-button size="tiny" class="br-oplist-add" @click="addRows([row])">
                    {{ $t('br.opList.add') }}
                  </n-button>
                </li>
              </ul>
            </section>

            <div
              v-edge-fade="current.unit.id"
              class="br-teams"
              :class="{ 'is-dragging': dragging }"
              data-drag-teams
            >
              <section
                v-for="row in rows"
                :key="row.id"
                class="br-team"
                :class="{ 'is-over': over === row.id && dragging?.from !== row.id }"
                :data-drop-side="row.id"
                :style="{ '--side': sideColor(row.id) }"
              >
                <h3 class="br-team-head">
                  {{ row.label }}
                  <span class="br-muted">({{ row.stats.pilots }})</span>
                </h3>
                <dl class="br-team-stats">
                  <div>
                    <dt>{{ $t('br.cols.iskLost') }}</dt>
                    <dd class="num">
                      {{ formatCompactPrice(row.stats.iskLost)
                      }}<EstimateTag v-if="row.stats.lostEstimated" total />
                    </dd>
                  </div>
                  <div>
                    <dt>{{ $t('br.cols.iskKilled') }}</dt>
                    <dd class="num">
                      {{ formatCompactPrice(row.stats.iskKilled)
                      }}<EstimateTag v-if="row.stats.killedEstimated" total />
                    </dd>
                  </div>
                  <div>
                    <dt>{{ $t('br.cols.efficiency') }}</dt>
                    <dd class="num">{{ percent(row.stats.efficiency) }}</dd>
                  </div>
                  <div>
                    <dt>{{ $t('br.team.shipsLost') }}</dt>
                    <dd class="num">{{ row.stats.shipsLost }}</dd>
                  </div>
                  <div>
                    <dt>{{ $t('br.team.damage') }}</dt>
                    <dd class="num">{{ formatDamage(row.stats.damageDone) }}</dd>
                  </div>
                  <div>
                    <dt>{{ $t('br.cols.points') }}</dt>
                    <dd class="num">
                      {{ Math.round(row.stats.pointsEarned) }}
                      <span class="br-muted">/ {{ Math.round(row.stats.pointsLost) }}</span>
                    </dd>
                  </div>
                </dl>
                <ul class="br-groups">
                  <li
                    v-if="row.partyKeys.includes('npc')"
                    class="br-drag"
                    :class="{ 'is-source': dragging?.party === 'npc' }"
                    @pointerdown="onPointerDown($event, 'npc', row.id)"
                  >
                    <span class="br-group-name">NPC</span>
                  </li>
                  <li
                    v-for="group in pilotData.get(row.id)?.groups ?? []"
                    :key="group.party"
                    class="br-drag"
                    :class="{ 'is-source': dragging?.party === group.party }"
                    @pointerdown="onPointerDown($event, group.party, row.id)"
                    @dragstart.prevent
                  >
                    <EveImage
                      :category="partyCategory(group.party)"
                      :id="partyId(group.party)"
                      :size="24"
                      :to="intelPartyPath(group.party)"
                    />
                    <span class="br-group-count">({{ group.pilots }})</span>
                    <router-link
                      class="br-zk br-group-name"
                      draggable="false"
                      :to="intelPartyPath(group.party)"
                      >{{ groupParts(row.id, group.party).main }}</router-link
                    >
                    <span
                      v-if="groupCorpIds(row.id, group.party).length"
                      class="br-muted br-group-corps"
                    >
                      ·
                      <template
                        v-for="(corpID, i) in groupCorpIds(row.id, group.party)"
                        :key="corpID"
                      >
                        <template v-if="i">, </template>
                        <router-link
                          class="br-zk"
                          draggable="false"
                          :to="intelEntityPath('corporation', corpID)"
                          >{{ nameOf(corpID) }}</router-link
                        >
                      </template>
                    </span>
                    <span
                      v-if="inferredParties.get(group.party)"
                      class="br-inferred"
                      :title="
                        $t('br.lone.detail', {
                          together: inferredParties.get(group.party)!.together,
                          against: inferredParties.get(group.party)!.against,
                          looked: inferredParties.get(group.party)!.looked,
                        })
                      "
                    >
                      {{ $t('br.lone.inferred') }}
                    </span>
                  </li>
                </ul>
                <details v-if="row.partyKeys.length" class="br-move">
                  <summary>{{ $t('br.detail.parties') }}</summary>
                  <ul>
                    <li v-for="key in row.partyKeys" :key="key">
                      <span v-if="key === 'npc'">{{ partyName(key) }}</span>
                      <router-link v-else class="br-zk" :to="intelPartyPath(key)">{{
                        partyName(key)
                      }}</router-link>
                      <select
                        :value="row.id"
                        :aria-label="$t('br.detail.moveTo')"
                        @change="moveParty(key, ($event.target as HTMLSelectElement).value)"
                      >
                        <option v-for="side in sideOptions" :key="side.id" :value="side.id">
                          {{ side.label }}
                        </option>
                        <option :value="NEW_SIDE">{{ $t('br.detail.newSide') }}</option>
                        <option :value="EXCLUDED_SIDE">{{ $t('br.detail.exclude') }}</option>
                      </select>
                    </li>
                  </ul>
                </details>
              </section>
              <div
                v-if="dragging"
                class="br-team br-drop-zone"
                :class="{ 'is-over': over === NEW_SIDE }"
                :data-drop-side="NEW_SIDE"
              >
                {{ $t('br.detail.dropNew') }}
              </div>
            </div>
            <section
              v-if="current.analysis.excluded.length"
              class="br-excluded"
              :class="{ 'is-over': over === EXCLUDED_SIDE && dragging?.from !== EXCLUDED_SIDE }"
              :data-drop-side="EXCLUDED_SIDE"
            >
              <h4>{{ $t('br.detail.excluded') }}</h4>
              <ul>
                <li
                  v-for="key in current.analysis.excluded"
                  :key="key"
                  class="br-drag"
                  :class="{ 'is-source': dragging?.party === key }"
                  @pointerdown="onPointerDown($event, key, EXCLUDED_SIDE)"
                >
                  <span v-if="key === 'npc'">{{ partyName(key) }}</span>
                  <router-link v-else class="br-zk" draggable="false" :to="intelPartyPath(key)">{{
                    partyName(key)
                  }}</router-link>
                  <select
                    :value="EXCLUDED_SIDE"
                    :aria-label="$t('br.detail.moveTo')"
                    @change="moveParty(key, ($event.target as HTMLSelectElement).value)"
                  >
                    <option :value="EXCLUDED_SIDE">{{ $t('br.detail.exclude') }}</option>
                    <option v-for="side in sideOptions" :key="side.id" :value="side.id">
                      {{ side.label }}
                    </option>
                    <option :value="NEW_SIDE">{{ $t('br.detail.newSide') }}</option>
                  </select>
                </li>
              </ul>
            </section>
            <div
              v-if="dragging && !current.analysis.excluded.length"
              class="br-drop-zone"
              :class="{ 'is-over': over === EXCLUDED_SIDE }"
              :data-drop-side="EXCLUDED_SIDE"
            >
              {{ $t('br.detail.dropExclude') }}
            </div>
            <p v-if="lookingUpLone" class="br-note" role="status">{{ $t('br.lone.looking') }}</p>
            <p v-if="isManual" class="br-note">
              <n-button size="tiny" quaternary @click="resetSides">{{
                $t('br.detail.reset')
              }}</n-button>
            </p>

            <section v-if="childList.length" class="br-children-block">
              <h3>
                {{ $t(`br.children.${current.unit.level}`, { count: childList.length }) }}
              </h3>
              <div class="br-scroll">
                <table class="br-table br-children">
                  <thead>
                    <tr>
                      <th>{{ $t('br.kills.time') }}</th>
                      <th>{{ $t('br.children.place') }}</th>
                      <th class="num">{{ $t('br.cols.kills') }}</th>
                      <th class="num">{{ $t('br.children.value') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="child in childList"
                      :key="child.id"
                      class="br-row-link"
                      :title="$t('br.children.open')"
                      @click="openChild(child)"
                    >
                      <td class="num">
                        {{ formatUtc(Date.parse(child.startedAt)) }}
                        <span class="br-muted">{{ childDuration(child) }}</span>
                      </td>
                      <td>
                        <span class="br-child-link">
                          {{ systemList(child.systems) }}
                        </span>
                        <span v-if="nearName(child.locationID)" class="br-muted">
                          ·
                          <i18n-t keypath="br.children.near" scope="global">
                            <template #name>
                              <LocationLink
                                :name="nearName(child.locationID)!"
                                :location-id="child.locationID"
                                :system-id="child.systems[0]"
                              />
                            </template>
                          </i18n-t>
                        </span>
                        <span
                          v-if="child.offsetKm !== undefined && !nearName(child.locationID)"
                          class="br-muted"
                        >
                          ·
                          {{
                            $t('br.children.offset', {
                              distance: formatDistance(child.offsetKm),
                            })
                          }}
                        </span>
                        <span v-if="child.children > 1" class="br-muted">
                          · {{ $t('br.children.inside', { count: child.children }) }}
                        </span>
                      </td>
                      <td class="num">{{ child.kills }}</td>
                      <td class="num">
                        {{ formatCompactPrice(child.isk)
                        }}<EstimateTag v-if="child.estimated" total />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <n-radio-group
              v-model:value="listMode"
              size="small"
              name="br-list-mode"
              class="br-curve-switch"
            >
              <n-radio-button value="pilot">{{ $t('br.listMode.pilot') }}</n-radio-button>
              <n-radio-button value="ship">{{ $t('br.listMode.ship') }}</n-radio-button>
            </n-radio-group>
            <n-tabs v-model:value="detailTab" type="line" size="small" animated>
              <n-tab-pane name="involved" :tab="$t('br.tabs.involved')">
                <n-radio-group
                  v-model:value="scoreCurve"
                  size="small"
                  name="br-score-curve"
                  class="br-curve-switch"
                >
                  <n-radio-button value="isk">{{ $t('br.curves.switchIsk') }}</n-radio-button>
                  <n-radio-button value="points">{{ $t('br.curves.switchPoints') }}</n-radio-button>
                </n-radio-group>
                <BattleCurves
                  :title="$t(`br.curves.${scoreCurve}`)"
                  :series="curveSeries(scoreCurve)"
                  :side-ids="rows.map((row) => row.id)"
                  :labels="sideLabels"
                  :start-ms="curves.startMs"
                  :end-ms="curves.endMs"
                  :format="scoreCurve === 'isk' ? formatCompactPrice : formatPoints"
                />
                <div v-edge-fade="current.unit.id" class="br-teams">
                  <section
                    v-for="row in rows"
                    :key="row.id"
                    class="br-team"
                    :style="{ '--side': sideColor(row.id) }"
                  >
                    <h4 class="br-team-head">{{ row.label }}</h4>
                    <div v-if="listMode === 'pilot'" class="br-scroll">
                      <table class="br-table br-pilots">
                        <thead>
                          <tr>
                            <th>{{ $t('br.pilots.pilot') }}</th>
                            <th class="num">{{ $t('br.pilots.damage') }}</th>
                            <th class="num">{{ $t('br.cols.kills') }}</th>
                            <th class="num">{{ $t('br.pilots.lostValue') }}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <template
                            v-for="pilot in pilotData.get(row.id)?.pilots ?? []"
                            :key="pilot.characterID"
                          >
                            <tr :class="{ 'is-lost': pilot.losses > 0 }">
                              <td>
                                <div class="br-pilot">
                                  <span class="br-ship-icon">
                                    <EveImage
                                      category="types"
                                      :id="pilot.ships[0]"
                                      :size="32"
                                      :title="pilot.ships.map(shipName).join(', ')"
                                      :href="
                                        lossUrl(
                                          pilot.shipUse[0]?.lossKillID,
                                          pilot.ships[0],
                                        )
                                      "
                                    />
                                    <EveImage
                                      v-if="mainPod(pilot)"
                                      class="br-pod"
                                      category="types"
                                      :id="mainPod(pilot)!.shipTypeID"
                                      :size="18"
                                      :title="podTitle(mainPod(pilot)!)"
                                      :href="
                                        lossUrl(mainPod(pilot)!.killmailID, mainPod(pilot)!.shipTypeID)
                                      "
                                    />
                                  </span>
                                  <div class="br-pilot-text">
                                    <strong>
                                      <router-link
                                        class="br-zk"
                                        :to="intelEntityPath('character', pilot.characterID)"
                                        >{{ characterName(pilot.characterID) }}</router-link
                                      >
                                    </strong>
                                    <span class="br-muted br-pilot-org">
                                      <router-link
                                        v-if="pilot.allianceID"
                                        class="br-zk"
                                        :to="intelEntityPath('alliance', pilot.allianceID)"
                                        >{{ nameOf(pilot.allianceID) }}</router-link
                                      >
                                      <template v-if="pilot.allianceID && pilot.corporationID">
                                        ·
                                      </template>
                                      <router-link
                                        v-if="pilot.corporationID"
                                        class="br-zk"
                                        :to="intelEntityPath('corporation', pilot.corporationID)"
                                        >{{ nameOf(pilot.corporationID) }}</router-link
                                      >
                                    </span>
                                    <span class="br-muted">
                                      <TypeLabel :type-id="pilot.ships[0] ?? 0" :name="shipName(pilot.ships[0] ?? 0)" :icon="false" />{{ ' ' }}
                                      <button
                                        v-if="pilot.shipRows.length > 1"
                                        type="button"
                                        class="br-ship-toggle"
                                        :aria-expanded="isShipsOpen(row.id, pilot.characterID)"
                                        @click="toggleShips(row.id, pilot.characterID)"
                                      >
                                        {{ isShipsOpen(row.id, pilot.characterID) ? '▾' : '▸' }}
                                        {{
                                          $t('br.pilots.shipTypes', { count: pilot.shipUse.length })
                                        }}
                                      </button>
                                    </span>
                                  </div>
                                  <span class="br-pilot-orgs">
                                    <EveImage
                                      v-if="pilot.corporationID"
                                      category="corporations"
                                      :id="pilot.corporationID"
                                      :size="24"
                                      :title="nameOf(pilot.corporationID)"
                                      :to="intelEntityPath('corporation', pilot.corporationID)"
                                    />
                                    <EveImage
                                      v-if="pilot.allianceID"
                                      category="alliances"
                                      :id="pilot.allianceID"
                                      :size="24"
                                      :title="nameOf(pilot.allianceID)"
                                      :to="intelEntityPath('alliance', pilot.allianceID)"
                                    />
                                  </span>
                                </div>
                              </td>
                              <td class="num">
                                {{ formatDamage(pilot.damage) }}
                                <span class="br-muted">
                                  ({{
                                    percent(shareOf(pilot.damage, pilotData.get(row.id)?.damage))
                                  }})
                                </span>
                              </td>
                              <td class="num">{{ pilot.kills }}</td>
                              <td class="num">
                                {{ pilot.losses ? formatCompactPrice(pilot.lostValue) : '—'
                                }}<EstimateTag v-if="pilot.estimated" />
                              </td>
                            </tr>
                            <template v-if="isShipsOpen(row.id, pilot.characterID)">
                              <tr
                                v-for="use in pilot.shipRows"
                                :key="`${use.shipTypeID}-${use.killmailID ?? 'alive'}`"
                                class="br-ship-use"
                                :class="{ 'is-lost': use.losses > 0 }"
                              >
                                <td>
                                  <div class="br-pilot br-pilot-ship">
                                    <span class="br-ship-icon">
                                      <EveImage
                                        category="types"
                                        :id="use.shipTypeID"
                                        :size="24"
                                        :href="lossUrl(use.killmailID, use.shipTypeID)"
                                      />
                                      <EveImage
                                        v-if="use.pod"
                                        class="br-pod"
                                        category="types"
                                        :id="use.pod.shipTypeID"
                                        :size="18"
                                        :title="podTitle(use.pod)"
                                        :href="lossUrl(use.pod.killmailID, use.pod.shipTypeID)"
                                      />
                                    </span>
                                    <TypeLabel :type-id="use.shipTypeID" :name="shipName(use.shipTypeID)" :icon="false" />
                                  </div>
                                </td>
                                <td class="num">
                                  {{ use.damage > 0 ? formatDamage(use.damage) : '—' }}
                                </td>
                                <td class="num">{{ use.kills }}</td>
                                <td class="num">
                                  {{ use.losses ? formatCompactPrice(use.lostValue) : '—'
                                  }}<EstimateTag v-if="use.estimated" />
                                </td>
                              </tr>
                            </template>
                          </template>
                        </tbody>
                      </table>
                    </div>
                    <div v-else class="br-scroll">
                      <table class="br-table br-pilots">
                        <thead>
                          <tr>
                            <th>{{ $t('br.listMode.shipCol') }}</th>
                            <th class="num">{{ $t('br.cols.pilots') }}</th>
                            <th class="num">{{ $t('br.pilots.damage') }}</th>
                            <th class="num">{{ $t('br.cols.kills') }}</th>
                            <th class="num">{{ $t('br.pilots.lostValue') }}</th>
                            <th class="num">{{ $t('br.cols.points') }}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr
                            v-for="ship in pilotData.get(row.id)?.ships ?? []"
                            :key="ship.shipTypeID"
                            :class="{ 'is-lost': ship.losses > 0 }"
                          >
                            <td>
                              <div class="br-pilot">
                                <EveImage
                                  category="types"
                                  :id="ship.shipTypeID"
                                  :size="32"
                                  :href="zkillShipUrl(ship.shipTypeID)"
                                />
                                <strong><TypeLabel :type-id="ship.shipTypeID" :name="shipName(ship.shipTypeID)" :icon="false" /></strong>
                                <TechBadge
                                  v-if="techOf(ship.shipTypeID)"
                                  :tech="techOf(ship.shipTypeID)!"
                                />
                              </div>
                            </td>
                            <td class="num">{{ ship.pilots }}</td>
                            <td class="num">
                              {{ formatDamage(ship.damage) }}
                              <span class="br-muted">({{ percent(ship.share) }})</span>
                            </td>
                            <td class="num">{{ ship.kills }}</td>
                            <td class="num">
                              {{ ship.losses ? formatCompactPrice(ship.lostValue) : '—'
                              }}<EstimateTag v-if="ship.estimated" total />
                            </td>
                            <td class="num">{{ ship.losses ? Math.round(ship.points) : '—' }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p v-if="row.stats.capsulesLost" class="br-muted br-pods">
                      {{ $t('br.detail.pods', { count: row.stats.capsulesLost }) }}
                    </p>
                  </section>
                </div>
              </n-tab-pane>

              <n-tab-pane name="damage" :tab="$t('br.tabs.damage')">
                <BattleCurves
                  :title="$t('br.curves.damage')"
                  :series="curveSeries('damage')"
                  :side-ids="rows.map((row) => row.id)"
                  :labels="sideLabels"
                  :start-ms="curves.startMs"
                  :end-ms="curves.endMs"
                  :format="formatDamage"
                />
                <div v-edge-fade="current.unit.id" class="br-teams">
                  <section
                    v-for="row in rows"
                    :key="row.id"
                    class="br-team"
                    :style="{ '--side': sideColor(row.id) }"
                  >
                    <h4 class="br-team-head">
                      {{ row.label }}
                      <span class="br-muted">{{
                        formatDamage(pilotData.get(row.id)?.damage ?? 0)
                      }}</span>
                    </h4>
                    <h5 v-if="listMode === 'ship'">{{ $t('br.damage.byShip') }}</h5>
                    <ul v-if="listMode === 'ship'" class="br-bars">
                      <li
                        v-for="ship in (pilotData.get(row.id)?.ships ?? []).filter(
                          (s) => s.damage > 0,
                        )"
                        :key="ship.shipTypeID"
                      >
                        <EveImage category="types" :id="ship.shipTypeID" :size="24" />
                        <span class="br-bar-name">
                          <TypeLabel :type-id="ship.shipTypeID" :name="shipName(ship.shipTypeID)" :icon="false" />{{ ' ' }}
                          <TechBadge
                            v-if="techOf(ship.shipTypeID)"
                            :tech="techOf(ship.shipTypeID)!"
                          />
                          <span class="br-muted">×{{ ship.pilots }}</span>
                        </span>
                        <span class="br-bar-track">
                          <span class="br-bar-fill" :style="{ width: `${ship.share * 100}%` }" />
                        </span>
                        <span class="num br-bar-value">
                          {{ formatDamage(ship.damage) }}
                          <span class="br-muted">({{ percent(ship.share) }})</span>
                        </span>
                      </li>
                    </ul>
                    <h5 v-if="listMode === 'pilot'">{{ $t('br.damage.byPilot') }}</h5>
                    <ul v-if="listMode === 'pilot'" class="br-bars">
                      <li
                        v-for="pilot in (pilotData.get(row.id)?.pilots ?? []).filter(
                          (p) => p.damage > 0,
                        )"
                        :key="pilot.characterID"
                      >
                        <EveImage category="types" :id="pilot.ships[0]" :size="24" />
                        <span class="br-bar-name">
                          <router-link
                            class="br-zk"
                            :to="intelEntityPath('character', pilot.characterID)"
                            >{{ characterName(pilot.characterID) }}</router-link
                          >
                        </span>
                        <span class="br-bar-track">
                          <span
                            class="br-bar-fill"
                            :style="{
                              width: `${shareOf(pilot.damage, pilotData.get(row.id)?.damage) * 100}%`,
                            }"
                          />
                        </span>
                        <span class="num br-bar-value">
                          {{ formatDamage(pilot.damage) }}
                          <span class="br-muted">
                            ({{ percent(shareOf(pilot.damage, pilotData.get(row.id)?.damage)) }})
                          </span>
                        </span>
                      </li>
                    </ul>
                  </section>
                </div>
                <p class="br-note">
                  {{ $t('br.damage.short') }}
                  <HelpHint :label="$t('help.calc')">{{ $t('br.damage.note') }}</HelpHint>
                </p>
              </n-tab-pane>

              <n-tab-pane name="timeline" :tab="$t('br.tabs.timeline')">
                <n-radio-group
                  v-model:value="timelineMetric"
                  size="small"
                  name="br-timeline-metric"
                  class="br-curve-switch"
                >
                  <n-radio-button value="isk">{{ $t('br.curves.switchIsk') }}</n-radio-button>
                  <n-radio-button value="points">{{ $t('br.curves.switchPoints') }}</n-radio-button>
                </n-radio-group>
                <BattleTimeline
                  :metric="timelineMetric"
                  :format="timelineMetric === 'isk' ? formatCompactPrice : formatPoints"
                  :kills="timelineKills"
                  :timeline="timeline"
                  :side-ids="rows.map((row) => row.id)"
                  :labels="Object.fromEntries(rows.map((row) => [row.id, row.label]))"
                />
                <p class="br-note">
                  {{
                    $t('br.timeline.axis', {
                      start: formatUtc(timeline.startMs),
                      end: formatUtc(
                        timeline.startMs + timeline.buckets.length * timeline.bucketMs,
                      ),
                      minutes: timeline.bucketMs / 60000,
                    })
                  }}
                </p>
              </n-tab-pane>

              <n-tab-pane name="kills" :tab="$t('br.tabs.kills', { count: killList.length })">
                <div class="br-scroll">
                  <table class="br-table br-kills">
                    <thead>
                      <tr>
                        <th>
                          {{ $t('br.kills.time') }}
                          <HelpHint :label="$t('help.controls')">{{ $t('br.kills.hint') }}</HelpHint>
                        </th>
                        <th v-if="current.unit.systems.length > 1">{{ $t('br.kills.system') }}</th>
                        <th>{{ $t('br.kills.ship') }}</th>
                        <th>{{ $t('br.kills.victim') }}</th>
                        <th>{{ $t('br.kills.side') }}</th>
                        <th class="num">{{ $t('br.kills.value') }}</th>
                        <th class="num">{{ $t('br.cols.points') }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="row in killList"
                        :key="row.killmailID"
                        class="br-row-link"
                        @click="openUrl(row.url)"
                      >
                        <td class="num">
                          <a :href="row.url" target="_blank" rel="noopener noreferrer" @click.stop>
                            {{ formatUtc(Date.parse(row.time)) }}
                          </a>
                        </td>
                        <td v-if="current.unit.systems.length > 1">
                          <LocationLink star-map :name="systemName(row.solarSystemID)" :system-id="row.solarSystemID" />
                        </td>
                        <td>
                          <EveImage category="types" :id="row.shipTypeID" :size="20" />{{ ' ' }}
                          <TypeLabel :type-id="row.shipTypeID" :name="shipName(row.shipTypeID)" :icon="false" @click.stop />{{ ' ' }}
                          <TechBadge
                            v-if="techOf(row.shipTypeID)"
                            :tech="techOf(row.shipTypeID)!"
                          />
                          <span
                            v-if="row.internal"
                            class="br-tag"
                            :title="$t('br.timeline.internalHint')"
                            >{{ $t('br.detail.internal') }}</span
                          >
                        </td>
                        <td class="br-victim">
                          <router-link
                            v-if="row.victimCharacterID"
                            class="br-zk"
                            :to="intelEntityPath('character', row.victimCharacterID)"
                            @click.stop
                            ><strong>{{ characterName(row.victimCharacterID) }}</strong></router-link
                          >
                          <div v-if="row.victimCorporationID">
                            <EveImage
                              category="corporations"
                              :id="row.victimCorporationID"
                              :size="20"
                              :to="intelEntityPath('corporation', row.victimCorporationID)"
                            />
                            <router-link
                              class="br-zk"
                              :to="intelEntityPath('corporation', row.victimCorporationID)"
                              @click.stop
                              >{{ nameOf(row.victimCorporationID) }}</router-link
                            >
                          </div>
                          <div v-if="row.victimAllianceID">
                            <EveImage
                              category="alliances"
                              :id="row.victimAllianceID"
                              :size="20"
                              :to="intelEntityPath('alliance', row.victimAllianceID)"
                            />
                            <router-link
                              class="br-zk"
                              :to="intelEntityPath('alliance', row.victimAllianceID)"
                              @click.stop
                              >{{ nameOf(row.victimAllianceID) }}</router-link
                            >
                          </div>
                          <template
                            v-if="
                              !row.victimCharacterID &&
                              !row.victimCorporationID &&
                              !row.victimAllianceID
                            "
                            >—</template
                          >
                        </td>
                        <td>
                          <span
                            v-if="row.sideId"
                            class="br-dot"
                            :style="{ background: colorOfSide(row.sideId) }"
                          />
                          {{ row.sideId ? (sideLabels[row.sideId] ?? row.sideId) : '—' }}
                        </td>
                        <td class="num">
                          {{ formatCompactPrice(row.isk) }}<EstimateTag v-if="row.estimated" />
                        </td>
                        <td class="num">{{ row.points }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </n-tab-pane>

              <n-tab-pane v-if="current.unit.links?.length" name="parts" :tab="$t('br.tabs.parts')">
                <h3>
                  {{ $t('br.composition.title') }}
                  <HelpHint :label="$t('help.calc')">{{ $t('br.composition.note') }}</HelpHint>
                </h3>
                <div v-edge-fade="current.unit.id" class="br-teams">
                  <section
                    v-for="row in rows"
                    :key="row.id"
                    class="br-team"
                    :style="{ '--side': sideColor(row.id) }"
                  >
                    <h4 class="br-team-head">{{ row.label }}</h4>
                    <p v-if="!composition.get(row.id)?.length" class="br-muted">—</p>
                    <ul v-else class="br-comp">
                      <li v-for="group in composition.get(row.id)" :key="group.groupID">
                        <div class="br-comp-group">
                          <span class="br-comp-name">
                            {{ group.name }}
                            <TechBadge v-if="group.t2" tech="t2" />
                          </span>
                          <span class="num">{{ group.count }}</span>
                          <span v-if="group.lost" class="br-muted num">
                            · {{ $t('br.composition.lost', { count: group.lost }) }}
                          </span>
                        </div>
                        <ul class="br-comp-types">
                          <li v-for="type in group.types" :key="type.shipTypeID">
                            <EveImage category="types" :id="type.shipTypeID" :size="24" />
                            <span class="br-comp-name">
                              <TypeLabel :type-id="type.shipTypeID" :name="shipName(type.shipTypeID)" :icon="false" />{{ ' ' }}
                              <TechBadge v-if="type.tech" :tech="type.tech" />
                            </span>
                            <span class="num">{{ type.count }}</span>
                            <span v-if="type.lost" class="br-muted num">
                              · {{ $t('br.composition.lost', { count: type.lost }) }}
                            </span>
                          </li>
                        </ul>
                      </li>
                    </ul>
                  </section>
                </div>
                <template v-if="current.unit.links?.length">
                  <h3>{{ $t('br.links.title') }}</h3>
                  <ul class="br-links">
                    <li v-for="(link, index) in current.unit.links" :key="index">
                      {{ linkText(link) }}
                    </li>
                  </ul>
                </template>
              </n-tab-pane>
            </n-tabs>
            <p class="br-note">
              {{ $t('br.noteShort') }}
              <HelpHint :label="$t('help.about')">{{ $t('br.note') }}</HelpHint>
            </p>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { AlertTriangle } from '@vicons/tabler';
import { computed, nextTick, onBeforeUnmount, onMounted } from 'vue';
import BrProgress from '@/modules/battle-report/ui/BrProgress.vue';
import EstimateTag from '@/modules/battle-report/ui/EstimateTag.vue';
import { resetKillPrices } from '@/modules/battle-report/domain/killValue';
import { vEdgeFade } from '@/modules/battle-report/ui/edgeFade';
import { useBrDrag } from '@/modules/battle-report/ui/useBrDrag';
import { useBrProgress } from '@/modules/battle-report/ui/useBrProgress';
import { getSystemRow, type SdeSystemSearchRow } from '@/core/industry';
import { parseUtcTime } from '@/modules/battle-report/domain/discover';
import { formatCompactPrice } from '@/shared/price/format';
import TechBadge from '@/modules/battle-report/ui/TechBadge.vue';
import BattleTimeline from '@/modules/battle-report/ui/BattleTimeline.vue';
import BattleCurves from '@/modules/battle-report/ui/BattleCurves.vue';
import { isInternalKill, isNpcOnly } from '@/modules/battle-report/domain/engagement';
import LocationLink from '@/shared/location/LocationLink.vue';
import EveImage from '@/modules/battle-report/ui/EveImage.vue';
import { mainPod, type PodLoss } from '@/modules/battle-report/domain/pilots';
import { sideColor } from '@/modules/battle-report/domain/colors';
import {
  intelEntityPath,
  zkillKillUrl,
  intelPartyPath,
  zkillShipUrl,
} from '@/modules/battle-report/domain/killList';
import { EXCLUDED_SIDE } from '@/modules/battle-report/domain/sides';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrNames } from '@/modules/battle-report/ui/useBrNames';
import { useBrOrgs } from '@/modules/battle-report/ui/useBrOrgs';
import { useBrCelestials } from '@/modules/battle-report/ui/useBrCelestials';
import { useBrSystemSearch } from '@/modules/battle-report/ui/useBrSystemSearch';
import { useBrOperationList } from '@/modules/battle-report/ui/useBrOperationList';
import type { OperationCandidate } from '@/modules/battle-report/domain/operationList';
import { useBrSnapshot } from '@/modules/battle-report/ui/useBrSnapshot';
import { useBrBattleList } from '@/modules/battle-report/ui/useBrBattleList';
import { editsFromQuery } from '@/modules/battle-report/domain/battleEdits';
import { useBrUnits } from '@/modules/battle-report/ui/useBrUnits';
import { useBrSides } from '@/modules/battle-report/ui/useBrSides';
import { useBrDetail } from '@/modules/battle-report/ui/useBrDetail';
import { useBrShare } from '@/modules/battle-report/ui/useBrShare';
import { useBrCurves } from '@/modules/battle-report/ui/useBrCurves';
import { useBrExpand } from '@/modules/battle-report/ui/useBrExpand';
import { useBrRun } from '@/modules/battle-report/ui/useBrRun';
import { useBrPaste } from '@/modules/battle-report/ui/useBrPaste';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { keepOnBack } from '@/shared/back/pageMemory';

const {
  i18n,
  route,
  router,
  lang,
  mode,
  partyText,
  opponentText,
  rangeNote,
  rangeValue,
  RANGE_MANY,
  killText,
  extraKillText,
  extraKills,
  addExtraKill,
  removeExtraKill,
  systemIDs,
  fromText,
  toText,
  rangeExpansion,
  loading,
  error,
  result,
  level,
  ourSideId,
  opExpansion,
  opKey,
  seedEngagementId,
  expansion,
  expansionSeed,
  expanding,
  expandError,
  manual,
  battleEdits,
  operationPool,
  shareCode,
  sharedAt,
  searchedSystem,
  selectedId,
  entityNames,
  systemRows,
  shipNames,
  shipGroups,
  shipVolumes,
  shipTech,
  formatUtc,
  percent,
  pendingState,
  zkbState,
} = useBrBase();
const { techOf, systemName, shipName, partyName } = useBrNames({
  shipTech,
  systemRows,
  lang,
  shipNames,
  entityNames,
});
const { rememberOrg, orgOptions } = useBrOrgs({ result, entityNames, partyText, opponentText });
const { nearName, loadCelestials } = useBrCelestials({ lang });
const { systemSearchRows, systemLoading, onSystemSearch, systemOptions, systemList } =
  useBrSystemSearch({ systemIDs, systemRows, lang, systemName });
const {
  seedUnit,
  seedSides,
  oursParties,
  unitsOfLevel,
  unitList,
  openChild,
  units,
  unitKey,
  currentUnit,
  lookingUpLone,
  current,
  inferredParties,
  isManual,
  timeline,
} = useBrUnits({
  operationPool,
  battleEdits,
  result,
  seedEngagementId,
  i18n,
  ourSideId,
  opExpansion,
  expansion,
  level,
  pendingState,
  selectedId,
  manual,
  partyName,
});
/** 搜索里没进任何一场的单封：已经归进当前列表里某一场的不再报 */
const isolatedShown = computed(() => {
  const used = new Set(
    units.value.flatMap((entry) => entry.unit.kills.map((kill) => kill.killmailID)),
  );
  return (result.value?.isolated ?? []).filter((kill) => !used.has(kill.killmailID));
});
const internalIsolated = computed(() => isolatedShown.value.filter(isInternalKill).length);
/** 从一封内部击杀进来、又挂不上任何战斗：只显示这一封 */
const loneInternal = computed(() => {
  const kills = seedUnit.value?.kills;
  if (expanding.value || units.value.length || kills?.length !== 1) return undefined;
  return isInternalKill(kills[0]!) ? kills[0] : undefined;
});
const { NEW_SIDE, moveParty, resetSides, linkText, rows } = useBrSides({
  current,
  unitKey,
  currentUnit,
  manual,
  i18n,
  partyName,
});
const { dragging, over, onPointerDown } = useBrDrag(moveParty);
const tracker = useBrProgress();
onBeforeUnmount(resetKillPrices);
const { progress } = tracker;
const {
  detailTab,
  listMode,
  withListMode,
  isShipsOpen,
  toggleShips,
  composition,
  pilotData,
  durationMinutes,
  totalPilots,
  partyCategory,
  partyId,
  lossUrl,
  openUrl,
  groupCorpIds,
  characterName,
  nameOf,
  orgText,
  groupParts,
  shareOf,
  formatDamage,
  colorOfSide,
} = useBrDetail({
  route,
  router,
  battleEdits,
  shareCode,
  shipGroups,
  i18n,
  shipVolumes,
  shipTech,
  entityNames,
  lang,
  rows,
  current,
  partyName,
});
const { checked, isChecked, toggleChecked, mergeChecked, splitUnit, restoreUnit, addToReport } =
  useBrBattleList({ battleEdits, selectedId });
const { sharing, shareStatus, copyShare, makeShareBlob } = useBrShare({
  current,
  systemList,
  i18n,
  formatUtc,
  rows,
  totalPilots,
  pilotData,
  partyCategory,
  partyId,
  groupParts,
  listMode,
  characterName,
  orgText,
  formatDamage,
  shipName,
  techOf,
});
const {
  curves,
  scoreCurve,
  timelineMetric,
  formatPoints,
  curveSeries,
  sideLabels,
  killList,
  timelineKills,
} = useBrCurves({ current, rows, colorOfSide, formatUtc, shipName });
const {
  childList,
  currentNear,
  formatDistance,
  childDuration,
  sideOptions,
  loadLabels,
  expand,
  zkbBar,
  retryZkb,
  stopZkbRefresh,
  scheduleZkbRefresh,
} = useBrExpand({
  current,
  seedUnit,
  oursParties,
  unitsOfLevel,
  unitList,
  loadCelestials,
  nearName,
  rows,
  entityNames,
  systemRows,
  shipNames,
  lang,
  shipGroups,
  shipVolumes,
  result,
  seedEngagementId,
  rangeExpansion,
  expansion,
  expansionSeed,
  selectedId,
  expanding,
  expandError,
  zkbState,
  i18n,
  level,
  ourSideId,
  opExpansion,
  opKey,
  operationPool,
  pendingState,
  loading,
  tracker,
});
const { operationList } = useBrOperationList({
  target: () => {
    const entry = current.value;
    if (level.value !== 'battle' || rangeExpansion.value || !entry) return undefined;
    if (isNpcOnly(entry.unit.kills)) return undefined;
    return { report: entry.unit, assignment: entry.analysis.assignment };
  },
  unitList: () => unitList.value,
  pool: operationPool,
  loadLabels,
  generation: () => result.value,
});
/** 行动列表里「回来的是哪一边」：团队名 */
const sideLabel = (sideId: string): string =>
  rows.value.find((row) => row.id === sideId)?.label ?? '';
const addRows = (picked: OperationCandidate[]) => {
  const report = operationList.value.report;
  if (report) {
    addToReport(
      report,
      picked.map((row) => row.battle.id),
    );
  }
};
/** 点一行：这场在左侧列表里时选中它；新查到、还没加入的只能加入 */
const selectRow = (row: OperationCandidate) => {
  if (unitList.value.some((unit) => unit.id === row.battle.id)) selectedId.value = row.battle.id;
};
const { onModeChange, run } = useBrRun({
  mode,
  zkbState,
  result,
  expansion,
  expansionSeed,
  opExpansion,
  opKey,
  seedEngagementId,
  selectedId,
  expandError,
  error,
  level,
  router,
  fromText,
  toText,
  systemIDs,
  i18n,
  loading,
  partyText,
  opponentText,
  entityNames,
  ourSideId,
  manual,
  battleEdits,
  searchedSystem,
  rangeExpansion,
  rangeNote,
  RANGE_MANY,
  killText,
  extraKills,
  stopZkbRefresh,
  loadLabels,
  scheduleZkbRefresh,
  expand,
  rememberOrg,
  withListMode,
  tracker,
});
useBrPaste({ i18n, mode, killText, extraKills, loading, error, result, onModeChange, run });

/** 按一套查询参数发起查询（地址栏里的，或者快照里保存的）；返回是否真的查了 */
const startFromQuery = async (query: Record<string, unknown>): Promise<boolean> => {
  if (query.view === 'ship') listMode.value = 'ship';
  const { kill, system, time } = query;
  if (typeof kill === 'string') {
    mode.value = 'kill';
    killText.value = kill;
    const more = typeof query.kills === 'string' ? query.kills : '';
    extraKills.value = more
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    await run();
  } else if (typeof query.campaign === 'string') {
    mode.value = 'campaign';
    const organizationLink = (value: string) =>
      `${value.startsWith('a:') ? '/alliance/' : '/corporation/'}${value.slice(2)}`;
    partyText.value = organizationLink(query.campaign);
    if (typeof query.vs === 'string') opponentText.value = organizationLink(query.vs);
    fromText.value = typeof query.from === 'string' ? query.from : '';
    toText.value = typeof query.to === 'string' ? query.to : '';
    await run();
  } else if (typeof query.systems === 'string' || typeof system === 'string') {
    mode.value = 'system';
    const ids = (typeof query.systems === 'string' ? query.systems : String(system))
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    if (!ids.length) return false;
    const rows = await Promise.all(ids.map((id) => getSystemRow(id).catch(() => undefined)));
    for (const row of rows) {
      if (row) systemRows.value.set(row[0], row);
    }
    systemRows.value = new Map(systemRows.value);
    systemSearchRows.value = rows.filter((row): row is SdeSystemSearchRow => !!row);
    systemIDs.value = ids;
    if (typeof query.from === 'string' && typeof query.to === 'string') {
      fromText.value = query.from;
      toText.value = query.to;
    } else if (typeof time === 'string') {
      // 旧链接：单个时间点，取前后各一小时
      const at = parseUtcTime(time);
      if (at === undefined) return false;
      fromText.value = formatUtc(at - 3_600_000);
      toText.value = formatUtc(at + 3_600_000);
    } else {
      return false;
    }
    await run();
  }
  return result.value !== null;
};
const { saving, saveStatus, saveError, save, openShare, requery } = useBrSnapshot({
  makeShareImage: () => makeShareBlob('og'),
  operationPool,
  route,
  router,
  i18n,
  level,
  selectedId,
  ourSideId,
  manual,
  battleEdits,
  result,
  expansion,
  opExpansion,
  shareCode,
  sharedAt,
  error,
  withListMode,
  startFromQuery: (query) => startFromQuery(query),
  stopZkbRefresh,
});
/** 后退回来：查询按地址重来一遍，再套上离开时的层级、选中的战斗和手动调整 */
const keptView = keepOnBack(
  'br.view',
  computed({
    get: () => ({
      level: level.value,
      selectedId: selectedId.value,
      ourSideId: ourSideId.value,
      manual: manual.value,
    }),
    set: () => undefined,
  }),
);
const restoreView = async () => {
  const view = keptView();
  if (!view || !result.value) return;
  manual.value = view.manual;
  ourSideId.value = view.ourSideId;
  if (level.value !== view.level) {
    level.value = view.level;
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (view.selectedId !== undefined) selectedId.value = view.selectedId;
};
onMounted(async () => {
  if (typeof route.query.share === 'string' && route.query.share) {
    await openShare(route.query.share);
    await restoreView();
    return;
  }
  const initialEdits = editsFromQuery(route.query.bm, route.query.bs, route.query.ba);
  const ran = await startFromQuery(route.query);
  // 链接里带的手动合并/拆开：等战斗列表出来之后再套上
  if (ran && (initialEdits.merges.length || initialEdits.splits.length)) {
    battleEdits.value = initialEdits;
  }
  await restoreView();
});

/** 逃生舱图标的悬停说明：名字和它的 ISK */
const podTitle = (pod: PodLoss) =>
  `${shipName(pod.shipTypeID)} · ${formatCompactPrice(pod.value)} ISK${pod.estimated ? ' ≈' : ''}`;
</script>

<style scoped>
.br-refill {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s2);
}
.br-refill .br-progress {
  flex: 1;
}
.br-body {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  min-width: 0;
}
.br-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.br-error {
  margin: 0;
  color: var(--bad, #e06c6c);
  font-size: var(--t-sm);
}
.br-input {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}
.br-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  align-items: flex-end;
}
.br-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 200px;
}
.br-grow {
  flex: 1 1 320px;
}
.br-layout {
  display: grid;
  grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
  gap: var(--s7);
  align-items: start;
}
@media (max-width: 800px) {
  .br-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
.br-list {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.br-list h2,
.br-detail h2,
.br-detail h3 {
  margin: 0;
  font-size: var(--t-md, 1rem);
}
.br-item {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  text-align: left;
  padding: var(--s4);
  color: inherit;
  background: transparent;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
  font: inherit;
}
.br-snapshot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  padding: var(--s3) var(--s4);
  border: 1px solid var(--accent);
  border-radius: var(--radius);
  background: var(--panel-2);
}
.br-item-row {
  display: flex;
  align-items: flex-start;
  gap: var(--s2);
}
.br-item-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}
.br-item-col .br-item {
  width: 100%;
}
.br-pick {
  margin-top: var(--s4);
}
.br-one-sided {
  vertical-align: middle;
  font-weight: normal;
}
.br-internal-kill {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.br-tag {
  align-self: flex-start;
  padding: 0 var(--s2);
  border: 1px solid var(--accent);
  border-radius: var(--radius);
  font-size: var(--t-sm);
}
.br-item-actions {
  display: flex;
  gap: var(--s3);
}
.br-item.is-active {
  border-color: var(--accent);
  background: var(--panel-2);
}
.br-ship-toggle {
  margin-left: var(--s2);
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent, #f0a830);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}
.br-ship-use td {
  background: rgba(255, 255, 255, 0.03);
}
/* 逃生舱小图标压在舰船图标右下角 */
.br-ship-icon {
  position: relative;
  flex: none;
  display: inline-flex;
}

.br-pod {
  position: absolute;
  right: -7px;
  bottom: -5px;
}

.br-pilot-ship {
  padding-left: var(--s6);
}
.br-kill-inputs {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.br-extra-kills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
}
.br-extra-kills :deep(.n-input) {
  max-width: 320px;
}
.br-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  padding: 2px var(--s3);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  font-size: var(--t-sm);
}
.br-chip button,
.br-chip button:hover {
  color: var(--accent, #f0a830);
}
.br-curve-switch {
  margin-bottom: var(--s3);
}
.br-comp,
.br-comp-types {
  list-style: none;
  margin: 0;
  padding: 0;
}
.br-comp-group {
  display: flex;
  gap: var(--s2);
  align-items: center;
  padding: var(--s1) 0;
  font-weight: 600;
}
.br-comp-name {
  flex: 1;
}
.br-comp-types {
  margin-left: var(--s3);
  padding-left: var(--s3);
  border-left: 1px solid var(--line);
}
.br-comp-types li {
  display: flex;
  gap: var(--s2);
  align-items: center;
  padding: 2px 0;
}
.br-victim div {
  display: flex;
  gap: var(--s2);
  align-items: center;
  white-space: normal;
}
.br-row-link {
  cursor: pointer;
}
.br-row-link:hover {
  background: var(--panel-2);
}
.br-zk {
  color: inherit;
  text-decoration: none;
}
.br-zk:hover {
  text-decoration: underline;
}
.br-child-link {
  color: inherit;
  text-decoration: underline dotted;
}
.br-muted {
  color: var(--muted);
}
.br-our {
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--t-sm);
  color: var(--muted);
}
.br-share {
  display: flex;
  align-items: center;
  gap: var(--s4);
}
.br-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--s4);
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.br-head-totals {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
  font-size: var(--t-sm);
}
.br-teams {
  display: flex;
  flex-wrap: nowrap;
  gap: var(--s5);
  align-items: flex-start;
  overflow-x: auto;
  scroll-snap-type: x proximity;
  overscroll-behavior-x: contain;
}
/* 吸附会把拖拽时的自动滚动拉回去 */
.br-teams.is-dragging {
  scroll-snap-type: none;
  /* 矮卡片下面的空白也能放 */
  align-items: stretch;
}
.br-teams[data-fade-right='true'] {
  mask-image: linear-gradient(to right, #000 calc(100% - 40px), transparent);
}
.br-teams[data-fade-left='true'] {
  mask-image: linear-gradient(to left, #000 calc(100% - 40px), transparent);
}
.br-teams[data-fade-left='true'][data-fade-right='true'] {
  mask-image: linear-gradient(
    to right,
    transparent,
    #000 40px,
    #000 calc(100% - 40px),
    transparent
  );
}
.br-team {
  /* 放得下就拉伸铺满，放不下保持固定宽度、横向滚动 */
  flex: 1 0 min(380px, 85vw);
  scroll-snap-align: start;
  min-width: 0;
  padding: var(--s4);
  border: 1px solid var(--line);
  border-top: 3px solid var(--side);
  border-radius: var(--radius);
  background: var(--panel);
}
.br-team.is-over {
  border-color: var(--side);
  box-shadow: inset 0 0 0 1px var(--side);
}
.br-drop-zone {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--s5);
  border: 1px dashed var(--line);
  border-radius: var(--radius);
  color: var(--muted);
  font-size: var(--t-sm);
  text-align: center;
}
.br-team.br-drop-zone {
  --side: var(--accent, #f0a830);
  flex-grow: 0;
  align-self: stretch;
  border: 1px dashed var(--line);
  background: none;
}
.br-drop-zone.is-over,
.br-excluded.is-over {
  border-color: var(--accent, #f0a830);
  outline: 1px solid var(--accent, #f0a830);
}
.br-drag {
  cursor: grab;
  user-select: none;
  -webkit-touch-callout: none;
}
.br-drag.is-source {
  opacity: 0.35;
}
.br-team-head {
  margin: 0 0 var(--s3);
  font-size: var(--t-md, 1rem);
  color: var(--side);
}
.br-team-stats {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--s2) var(--s5);
  margin: 0 0 var(--s4);
  font-size: var(--t-sm);
}
.br-team-stats div {
  display: flex;
  justify-content: space-between;
  gap: var(--s3);
}
.br-team-stats dt {
  color: var(--muted);
}
.br-team-stats dd {
  margin: 0;
}
.br-groups {
  list-style: none;
  margin: 0 0 var(--s3);
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.br-groups li {
  display: flex;
  align-items: center;
  gap: var(--s3);
}
.br-inferred {
  flex: none;
  padding: 0 var(--s2);
  font-size: var(--t-xs);
  color: var(--accent);
  border: 1px solid var(--accent);
  border-radius: var(--radius);
}
.br-group-count {
  color: var(--muted);
}
.br-group-name {
  /* 名字先占位，后面的军团列表自己换行 */
  flex-shrink: 0;
  max-width: 60%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.br-pilots tr.is-lost td {
  background: rgba(190, 50, 50, 0.16);
}
.br-pilot {
  display: flex;
  align-items: center;
  gap: var(--s3);
}
.br-pilot-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.br-pilot-orgs {
  display: flex;
  gap: var(--s2);
}
.br-pods {
  margin: var(--s3) 0 0;
}
.br-dot {
  display: inline-block;
  width: 0.6em;
  height: 0.6em;
  margin-right: var(--s2);
  border-radius: 50%;
}
.br-bars {
  list-style: none;
  margin: 0 0 var(--s4);
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.br-bars li {
  display: grid;
  grid-template-columns: 24px minmax(80px, 1.2fr) minmax(60px, 1fr) auto;
  align-items: center;
  gap: var(--s3);
}
.br-bar-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.br-bar-track {
  height: 8px;
  border-radius: 4px;
  background: var(--panel-2);
}
.br-bar-fill {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--side);
}
.br-bar-value {
  text-align: right;
  white-space: nowrap;
}
.br-team h5 {
  margin: var(--s3) 0 var(--s2);
  font-size: var(--t-sm);
  color: var(--muted);
}
.br-levels {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  align-items: center;
}
.br-move summary {
  cursor: pointer;
  color: var(--muted);
  font-size: var(--t-xs);
}
.br-move ul {
  list-style: none;
  margin: var(--s2) 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.br-move li {
  display: flex;
  justify-content: space-between;
  gap: var(--s3);
  font-size: var(--t-xs);
}
.br-links {
  margin: 0;
  padding-left: var(--s7);
  font-size: var(--t-sm);
  color: var(--text-soft);
}
.br-detail {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}
.br-scroll {
  overflow-x: auto;
}
.br-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-sm);
}
.br-table th,
.br-table td {
  padding: var(--s3) var(--s4);
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}
.br-table .num {
  text-align: right;
  white-space: nowrap;
}
.br-parties {
  color: var(--muted);
  font-size: var(--t-xs);
}
.br-ships {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--s5);
}
.br-ship-card {
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.br-ship-card ul {
  list-style: none;
  margin: var(--s3) 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.br-ship-card li {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
}
.br-callout {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border: 1px solid var(--warn);
  border-left-width: 4px;
  background: var(--warn-soft);
  border-radius: var(--radius);
  padding: 8px 12px;
  font-size: var(--t-sm);
}

.br-callout p {
  margin: 0;
}

.br-callout-icon {
  flex: none;
  margin-top: 2px;
  font-size: 18px;
  color: var(--warn);
}

.br-oplist.br-callout {
  display: block;
  border: 1px solid var(--warn);
  border-left-width: 4px;
}

.br-oplist {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 10px 12px;
  margin-bottom: 12px;
}

.br-oplist-head {
  display: flex;
  gap: 12px;
  justify-content: space-between;
  align-items: flex-start;
}

.br-oplist-head h3 {
  margin: 0;
  font-size: 14px;
}

.br-oplist ul {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  max-height: 260px;
  overflow: auto;
}

.br-oplist-row {
  display: flex;
  gap: 8px;
  align-items: center;
  border-top: 1px solid var(--line);
}

.br-oplist-main {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 6px 0;
  background: none;
  border: 0;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
</style>
