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
                <a :href="`https://zkillboard.com/kill/${id}/`" target="_blank" rel="noopener noreferrer">{{ id }}</a>
                <button type="button" :title="$t('br.input.removeKill')" @click="removeExtraKill(id)">×</button>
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
          <span class="br-note">{{
            $t(mode === 'kill' ? 'br.level.hintKill' : 'br.level.hintRange')
          }}</span>
        </div>
        <p v-if="expanding" class="br-note">{{ $t('br.status.tracking') }}</p>
        <p v-if="zkbPending > 0" class="br-note" role="status">
          {{ $t('br.status.zkbFilling', { count: zkbPending }) }}
        </p>
        <p v-if="expandError" class="br-error" role="alert">{{ expandError }}</p>
        <p class="br-note">
          {{
            $t('br.results.window', {
              from: formatUtc(result.fromMs),
              to: formatUtc(result.toMs),
              system: systemName(searchedSystem),
            })
          }}
          <template v-if="result.isolated.length">
            {{ $t('br.results.isolated', { count: result.isolated.length }) }}
          </template>
        </p>
        <p v-if="!units.length && !expanding" class="br-note">{{ $t('br.results.none') }}</p>

        <div v-else-if="units.length" class="br-layout">
          <aside class="br-list" :aria-label="$t('br.results.title')">
            <h2>{{ $t(`br.level.${level}`) }}</h2>
            <button
              v-for="entry in units"
              :key="entry.unit.id"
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
              </span>
            </button>
          </aside>

          <div v-if="current" class="br-detail">
            <header class="br-head">
              <div>
                <h2>{{ systemList(current.unit.systems) }}</h2>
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
                    · {{ $t('br.children.near', { name: currentNear }) }}
                  </template>
                </p>
              </div>
              <div class="br-head-totals">
                <span>{{
                  $t('br.head.totalLost', { isk: formatCompactPrice(current.analysis.iskTotal) })
                }}</span>
                <span>{{ $t('br.head.pilots', { count: totalPilots }) }}</span>
                <span>{{ $t('br.head.kills', { count: current.unit.kills.length }) }}</span>
                <n-button size="small" :loading="sharing" @click="copyShare">
                  {{ $t('br.share.copy') }}
                </n-button>
                <span v-if="shareStatus" class="br-note" role="status">{{ shareStatus }}</span>
              </div>
            </header>

            <div class="br-teams">
              <section
                v-for="(row, index) in rows"
                :key="row.id"
                class="br-team"
                :style="{ '--side': sideColor(row.id, index) }"
              >
                <h3 class="br-team-head">
                  {{ row.label }}
                  <span class="br-muted">({{ row.stats.pilots }})</span>
                </h3>
                <dl class="br-team-stats">
                  <div>
                    <dt>{{ $t('br.cols.iskLost') }}</dt>
                    <dd class="num">{{ formatCompactPrice(row.stats.iskLost) }}</dd>
                  </div>
                  <div>
                    <dt>{{ $t('br.cols.iskKilled') }}</dt>
                    <dd class="num">{{ formatCompactPrice(row.stats.iskKilled) }}</dd>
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
                  <li v-for="group in pilotData.get(row.id)?.groups ?? []" :key="group.party">
                    <EveImage
                      :category="partyCategory(group.party)"
                      :id="partyId(group.party)"
                      :size="24"
                      :href="zkillPartyUrl(group.party)"
                    />
                    <span class="br-group-count">({{ group.pilots }})</span>
                    <a
                      class="br-zk br-group-name"
                      :href="zkillPartyUrl(group.party)"
                      target="_blank"
                      rel="noopener noreferrer"
                      >{{ groupParts(row.id, group.party).main }}</a
                    >
                    <span v-if="groupCorpIds(row.id, group.party).length" class="br-muted br-group-corps">
                      ·
                      <template v-for="(corpID, i) in groupCorpIds(row.id, group.party)" :key="corpID">
                        <template v-if="i">, </template>
                        <a
                          class="br-zk"
                          :href="zkillEntityUrl('corporation', corpID)"
                          target="_blank"
                          rel="noopener noreferrer"
                          >{{ nameOf(corpID) }}</a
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
                      <button
                        type="button"
                        class="br-arrow"
                        :disabled="index === 0"
                        :title="$t('br.detail.moveLeft')"
                        :aria-label="$t('br.detail.moveLeft')"
                        @click="moveParty(key, rows[index - 1]!.id)"
                      >
                        ◀
                      </button>
                      <button
                        type="button"
                        class="br-arrow"
                        :title="$t('br.detail.moveRight')"
                        :aria-label="$t('br.detail.moveRight')"
                        @click="moveParty(key, index === rows.length - 1 ? NEW_SIDE : rows[index + 1]!.id)"
                      >
                        ▶
                      </button>
                      <span>{{ partyName(key) }}</span>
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
            </div>
            <section v-if="current.analysis.excluded.length" class="br-excluded">
              <h4>{{ $t('br.detail.excluded') }}</h4>
              <ul>
                <li v-for="key in current.analysis.excluded" :key="key">
                  <span>{{ partyName(key) }}</span>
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
                          · {{ $t('br.children.near', { name: nearName(child.locationID) }) }}
                        </span>
                        <span v-if="child.offsetKm !== undefined && !nearName(child.locationID)" class="br-muted">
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
                      <td class="num">{{ formatCompactPrice(child.isk) }}</td>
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
                <div class="br-teams">
                  <section
                    v-for="(row, index) in rows"
                    :key="row.id"
                    class="br-team"
                    :style="{ '--side': sideColor(row.id, index) }"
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
                                <EveImage
                                  category="types"
                                  :id="pilot.ships[0]"
                                  :size="32"
                                  :title="pilot.ships.map(shipName).join(', ')"
                                  :href="lossUrl(pilot.shipRows[0]?.killmailID, pilot.shipRows[0]?.shipTypeID)"
                                />
                                <div class="br-pilot-text">
                                  <strong>
                                    <a
                                      class="br-zk"
                                      :href="zkillEntityUrl('character', pilot.characterID)"
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      >{{ characterName(pilot.characterID) }}</a
                                    >
                                  </strong>
                                  <span class="br-muted br-pilot-org">
                                    <a
                                      v-if="pilot.allianceID"
                                      class="br-zk"
                                      :href="zkillEntityUrl('alliance', pilot.allianceID)"
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      >{{ nameOf(pilot.allianceID) }}</a
                                    >
                                    <template v-if="pilot.allianceID && pilot.corporationID"> · </template>
                                    <a
                                      v-if="pilot.corporationID"
                                      class="br-zk"
                                      :href="zkillEntityUrl('corporation', pilot.corporationID)"
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      >{{ nameOf(pilot.corporationID) }}</a
                                    >
                                  </span>
                                  <span class="br-muted">
                                    {{ shipName(pilot.ships[0] ?? 0) }}
                                    <button
                                      v-if="pilot.shipRows.length > 1"
                                      type="button"
                                      class="br-ship-toggle"
                                      :aria-expanded="isShipsOpen(row.id, pilot.characterID)"
                                      @click="toggleShips(row.id, pilot.characterID)"
                                    >
                                      {{ isShipsOpen(row.id, pilot.characterID) ? '▾' : '▸' }}
                                      {{ $t('br.pilots.shipTypes', { count: pilot.shipUse.length }) }}
                                    </button>
                                  </span>
                                </div>
                                <span class="br-pilot-orgs">
                                  <EveImage
                                    v-if="pilot.corporationID"
                                    category="corporations"
                                    :id="pilot.corporationID"
                                    :size="24"
                                    :title="entityNames.get(pilot.corporationID)"
                                    :href="zkillEntityUrl('corporation', pilot.corporationID)"
                                  />
                                  <EveImage
                                    v-if="pilot.allianceID"
                                    category="alliances"
                                    :id="pilot.allianceID"
                                    :size="24"
                                    :title="entityNames.get(pilot.allianceID)"
                                    :href="zkillEntityUrl('alliance', pilot.allianceID)"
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
                              {{ pilot.losses ? formatCompactPrice(pilot.lostValue) : '—' }}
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
                                  <EveImage
                                    category="types"
                                    :id="use.shipTypeID"
                                    :size="24"
                                    :href="lossUrl(use.killmailID, use.shipTypeID)"
                                  />
                                  <span>{{ shipName(use.shipTypeID) }}</span>
                                </div>
                              </td>
                              <td class="num">
                                {{ use.damage > 0 ? formatDamage(use.damage) : '—' }}
                              </td>
                              <td class="num">{{ use.kills }}</td>
                              <td class="num">
                                {{ use.losses ? formatCompactPrice(use.lostValue) : '—' }}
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
                                <strong>{{ shipName(ship.shipTypeID) }}</strong>
                                <TechBadge v-if="techOf(ship.shipTypeID)" :tech="techOf(ship.shipTypeID)!" />
                              </div>
                            </td>
                            <td class="num">{{ ship.pilots }}</td>
                            <td class="num">
                              {{ formatDamage(ship.damage) }}
                              <span class="br-muted">({{ percent(ship.share) }})</span>
                            </td>
                            <td class="num">{{ ship.kills }}</td>
                            <td class="num">
                              {{ ship.losses ? formatCompactPrice(ship.lostValue) : '—' }}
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
                <div class="br-teams">
                  <section
                    v-for="(row, index) in rows"
                    :key="row.id"
                    class="br-team"
                    :style="{ '--side': sideColor(row.id, index) }"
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
                          {{ shipName(ship.shipTypeID) }}
                          <TechBadge v-if="techOf(ship.shipTypeID)" :tech="techOf(ship.shipTypeID)!" />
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
                          <a
                            class="br-zk"
                            :href="zkillEntityUrl('character', pilot.characterID)"
                            target="_blank"
                            rel="noopener noreferrer"
                            >{{ characterName(pilot.characterID) }}</a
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
                <p class="br-note">{{ $t('br.damage.note') }}</p>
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
                        <th>{{ $t('br.kills.time') }}</th>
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
                          {{ systemName(row.solarSystemID) }}
                        </td>
                        <td>
                          <EveImage category="types" :id="row.shipTypeID" :size="20" />
                          {{ shipName(row.shipTypeID) }}
                          <TechBadge v-if="techOf(row.shipTypeID)" :tech="techOf(row.shipTypeID)!" />
                        </td>
                        <td class="br-victim">
                          <a
                            v-if="row.victimCharacterID"
                            class="br-zk"
                            :href="zkillEntityUrl('character', row.victimCharacterID)"
                            target="_blank"
                            rel="noopener noreferrer"
                            @click.stop
                            ><strong>{{ characterName(row.victimCharacterID) }}</strong></a
                          >
                          <div v-if="row.victimCorporationID">
                            <EveImage
                              category="corporations"
                              :id="row.victimCorporationID"
                              :size="20"
                              :href="zkillEntityUrl('corporation', row.victimCorporationID)"
                            />
                            <a
                              class="br-zk"
                              :href="zkillEntityUrl('corporation', row.victimCorporationID)"
                              target="_blank"
                              rel="noopener noreferrer"
                              @click.stop
                              >{{ nameOf(row.victimCorporationID) }}</a
                            >
                          </div>
                          <div v-if="row.victimAllianceID">
                            <EveImage
                              category="alliances"
                              :id="row.victimAllianceID"
                              :size="20"
                              :href="zkillEntityUrl('alliance', row.victimAllianceID)"
                            />
                            <a
                              class="br-zk"
                              :href="zkillEntityUrl('alliance', row.victimAllianceID)"
                              target="_blank"
                              rel="noopener noreferrer"
                              @click.stop
                              >{{ nameOf(row.victimAllianceID) }}</a
                            >
                          </div>
                          <template v-if="!row.victimCharacterID && !row.victimCorporationID && !row.victimAllianceID"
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
                        <td class="num">{{ formatCompactPrice(row.isk) }}</td>
                        <td class="num">{{ row.points }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p class="br-note">{{ $t('br.kills.hint') }}</p>
              </n-tab-pane>

              <n-tab-pane
                v-if="current.unit.links?.length"
                name="parts"
                :tab="$t('br.tabs.parts')"
              >
                <h3>{{ $t('br.composition.title') }}</h3>
                <div class="br-teams">
                  <section
                    v-for="(row, index) in rows"
                    :key="row.id"
                    class="br-team"
                    :style="{ '--side': sideColor(row.id, index) }"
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
                              {{ shipName(type.shipTypeID) }}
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
                <p class="br-note">{{ $t('br.composition.note') }}</p>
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
            <p class="br-note">{{ $t('br.note') }}</p>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { resolveEntityNames } from '@/core/esi/entityNames';
import { backendNameSearch } from '@/core/backend/esiProvider';
import { resolveCelestialNames } from '@/core/esi/celestials';
import {
  getSystemRow,
  searchSystems,
  systemRowName,
  type SdeSystemSearchRow,
} from '@/core/industry';
import { getGroup, getType, pickLocale } from '@/core/sde';
import { getBadgeUrls, getImageUrl } from '@/core/images';
import { killSource } from '@/core/capabilities/kills';
import { formatCompactPrice } from '@/shared/price/format';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { buildComposition } from '@/modules/battle-report/domain/composition';
import { buildShipTech, type ShipTech } from '@/modules/battle-report/domain/shipTech';
import { loadFittingIndexRows } from '@/core/sde/fittingIndex';
import TechBadge from '@/modules/battle-report/ui/TechBadge.vue';
import BattleTimeline from '@/modules/battle-report/ui/BattleTimeline.vue';
import BattleCurves from '@/modules/battle-report/ui/BattleCurves.vue';
import { buildCurves } from '@/modules/battle-report/domain/curves';
import {
  analyzeKills,
  entityIdsOf,
  unitOfEngagement,
  unitOfRange,
  type BattleLevel,
  type BattleUnit,
} from '@/modules/battle-report/domain/analysis';
import type { UnitLink } from '@/modules/battle-report/domain/battle';
import {
  buildShareModel,
  canvasToBlob,
  copyImageBlob,
  downloadBlob,
  renderShareCanvas,
} from '@/modules/battle-report/domain/share';
import EveImage from '@/modules/battle-report/ui/EveImage.vue';
import { sideColor, OTHER_COLOR } from '@/modules/battle-report/domain/colors';
import { findLoneParties, inferLoneParties, type LoneEvidence } from '@/modules/battle-report/domain/lone';
import { characterIdsOf, computePilots } from '@/modules/battle-report/domain/pilots';
import type { SideDamage } from '@/modules/battle-report/domain/pilots';
import {
  buildChildList,
  buildKillList,
  commonLocation,
  type ChildRow,
  zkillEntityUrl,
  zkillKillUrl,
  zkillPartyUrl,
  zkillShipUrl,
} from '@/modules/battle-report/domain/killList';
import { buildTimeline, type TimelineKill } from '@/modules/battle-report/domain/timeline';
import { analyzeOperation } from '@/modules/battle-report/domain/operation';
import {
  expandBattles,
  expandOperations,
  type BattleExpansion,
  type OperationExpansion,
} from '@/modules/battle-report/domain/track';
import { pickerValueToUtc, utcToPickerValue } from '@/modules/battle-report/domain/pickerTime';
import { resolveOrganization } from '@/core/esi/organizations';
import { loadTopology } from '@/modules/battle-report/domain/topologyLoader';
import {
  discoverAll,
  discoverCampaign,
  discoverRange,
  MAX_RANGE_MS,
  parseKillInput,
  parseUtcTime,
  type DiscoverResult,
} from '@/modules/battle-report/domain/discover';
import { clusterSides, EXCLUDED_SIDE, OTHER_SIDE, type PartyKey } from '@/modules/battle-report/domain/sides';
import type { SideStats } from '@/modules/battle-report/domain/stats';

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const mode = ref<'kill' | 'system' | 'campaign'>('kill');
const partyText = ref('');
const opponentText = ref('');
const rangeNote = ref('');

/** 日期时间选择控件：值是毫秒时间戳，界面显示 UTC 的墙上时间 */
const rangeValue = computed<[number, number] | null>({
  get() {
    const from = parseUtcTime(fromText.value);
    const to = parseUtcTime(toText.value);
    return from !== undefined && to !== undefined
      ? ([utcToPickerValue(from), utcToPickerValue(to)] as [number, number])
      : null;
  },
  set(value: [number, number] | null) {
    if (!value) {
      fromText.value = '';
      toText.value = '';
      return;
    }
    fromText.value = formatUtc(pickerValueToUtc(value[0]));
    toText.value = formatUtc(pickerValueToUtc(value[1]));
  },
});

/**
 * 联盟/军团名称的自动完成。ESI 现在没有公开的名称搜索（只有要登录授权的角色搜索），
 * zKillboard 也没有公开的搜索接口，所以候选来自三处：这个浏览器里查过的、当前战报里出现过的，
 * 和后端在击杀里见过的联盟/军团（前缀匹配，后端不可用时没有这一项）。
 */
const RECENT_KEY = 'br.recentOrgs';
const loadRecent = (): string[] => {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((name) => typeof name === 'string') : [];
  } catch {
    return [];
  }
};
const recentOrgs = ref<string[]>(loadRecent());
const rememberOrg = (name: string) => {
  recentOrgs.value = [name, ...recentOrgs.value.filter((value) => value !== name)].slice(0, 30);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentOrgs.value));
  } catch {
    // 存不下就只在本次页面里记着
  }
};
const seenOrgNames = computed<string[]>(() => {
  const names = new Set<string>();
  for (const kill of result.value?.kills ?? []) {
    for (const who of [kill.victim, ...kill.attackers]) {
      for (const id of [who.allianceID, who.corporationID]) {
        const name = id ? entityNames.value.get(id) : undefined;
        if (name) names.add(name);
      }
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
});
/** 后端按前缀给的候选（击杀里见过的联盟和军团），按输入防抖后取；后端不可用时没有 */
const remoteOrgs = ref(new Map<string, string[]>());
const REMOTE_DEBOUNCE_MS = 300;
const remoteTimers = new Map<string, ReturnType<typeof setTimeout>>();
const queryRemoteOrgs = (text: string) => {
  const key = text.trim().toLowerCase();
  if ([...key].length < 2 || remoteOrgs.value.has(key)) return;
  clearTimeout(remoteTimers.get(key));
  remoteTimers.set(
    key,
    setTimeout(async () => {
      remoteTimers.delete(key);
      const names = await backendNameSearch(key, ['alliance', 'corporation']);
      remoteOrgs.value = new Map(remoteOrgs.value).set(key, names);
    }, REMOTE_DEBOUNCE_MS),
  );
};
watch([partyText, opponentText], ([party, opponent]) => {
  queryRemoteOrgs(party);
  queryRemoteOrgs(opponent);
});
onBeforeUnmount(() => {
  for (const timer of remoteTimers.values()) clearTimeout(timer);
});
const orgOptions = (text: string) => {
  const query = text.trim().toLowerCase();
  const all = [
    ...new Set([...recentOrgs.value, ...seenOrgNames.value, ...(remoteOrgs.value.get(query) ?? [])]),
  ];
  return all
    .filter((name) => !query || name.toLowerCase().includes(query))
    .filter((name) => name.toLowerCase() !== query)
    .slice(0, 12)
    .map((name) => ({ label: name, value: name }));
};
const RANGE_MANY = 1500;
const killText = ref('');
/** 追加的源击杀：把它们所在的战斗一起合并进来 */
const extraKillText = ref('');
const extraKills = ref<number[]>([]);
const addExtraKill = () => {
  const id = parseKillInput(extraKillText.value);
  if (!id) {
    error.value = i18n.t('br.errors.badKill');
    return;
  }
  const primary = parseKillInput(killText.value);
  if (id !== primary && !extraKills.value.includes(id)) extraKills.value = [...extraKills.value, id];
  extraKillText.value = '';
};
const removeExtraKill = (id: number) => {
  extraKills.value = extraKills.value.filter((value) => value !== id);
};
const systemIDs = ref<number[]>([]);
const fromText = ref('');
const toText = ref('');
/** "星系与时间区间"的汇总：区间里的全部击杀合成一个单元，不做追击 */
const rangeExpansion = ref<BattleExpansion | null>(null);
const loading = ref(false);
const error = ref('');

const result = ref<DiscoverResult | null>(null);
/** 按击杀查默认看整场战斗；"按系统与时间"附加模式从遭遇开始 */
const level = ref<BattleLevel>('battle');
const ourSideId = ref('side-1');
const opExpansion = ref<OperationExpansion | null>(null);
const opKey = ref('');
/** 战斗层的起点：用户在遭遇层选中的那个遭遇 */
const seedEngagementId = ref<number | undefined>();
const expansion = ref<BattleExpansion | null>(null);
const expansionSeed = ref<number | undefined>();
const expanding = ref(false);
const expandError = ref('');
/** 手动调整过的归属，按 层级:单元 保存 */
const manual = ref(new Map<string, Map<PartyKey, string>>());
const searchedSystem = ref(0);
const selectedId = ref<number | undefined>();
const entityNames = ref(new Map<number, string>());
const systemRows = ref(new Map<number, SdeSystemSearchRow>());
const shipNames = ref(new Map<number, string>());
/** 船型 → 舰种分类（战列舰、巡洋舰……），舰队组成用 */
const shipGroups = ref(new Map<number, { groupID: number; name: string }>());
/** 船型 → 体积（SDE），舰队组成按它从大到小排 */
const shipVolumes = ref(new Map<number, number>());
/** 船型和舰种的科技等级（T2、T3、势力），来自可装配物品索引；读不到就不加角标 */
const shipTech = ref<ShipTech>({ byType: new Map(), t2Groups: new Set() });
void loadFittingIndexRows()
  .then((rows) => {
    shipTech.value = buildShipTech(rows);
  })
  .catch(() => undefined);
const techOf = (typeID: number) => shipTech.value.byType.get(typeID);

const formatUtc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

const systemName = (id: number | undefined): string => {
  const row = id ? systemRows.value.get(id) : undefined;
  return row ? systemRowName(row, lang.value) : String(id ?? '');
};
const shipName = (id: number): string => shipNames.value.get(id) ?? String(id);
const partyName = (key: string): string => {
  const id = Number(key.slice(2));
  return entityNames.value.get(id) ?? key.slice(2);
};

// 星系搜索
const systemSearchRows = ref<SdeSystemSearchRow[]>([]);
const systemLoading = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
const onSystemSearch = (query: string) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!query.trim()) return;
    systemLoading.value = true;
    try {
      systemSearchRows.value = await searchSystems(query.trim());
    } finally {
      systemLoading.value = false;
    }
  }, 200);
};
const systemOptions = computed(() => {
  const list = [...systemSearchRows.value];
  for (const id of systemIDs.value) {
    const chosen = systemRows.value.get(id);
    if (chosen && !list.some((row) => row[0] === chosen[0])) list.unshift(chosen);
  }
  return list.map((row) => ({
    value: row[0],
    label: `${systemRowName(row, lang.value)} (${row[4].toFixed(2)})`,
  }));
});

const systemList = (ids: number[]) => ids.map((id) => systemName(id)).join(' → ');

/** 切换查询方式：丢掉上一个模式的结果，层级回到该模式的默认值 */
const onModeChange = (value: string) => {
  if (value !== 'kill' && value !== 'system' && value !== 'campaign') return;
  if (mode.value === value) return;
  stopZkbRefresh();
  zkbTarget = undefined;
  mode.value = value;
  result.value = null;
  expansion.value = null;
  expansionSeed.value = undefined;
  opExpansion.value = null;
  opKey.value = '';
  seedEngagementId.value = undefined;
  selectedId.value = undefined;
  expandError.value = '';
  error.value = '';
  level.value = value === 'kill' ? 'battle' : 'engagement';
  router.replace({ query: {} }).catch(() => undefined);
};

/** zKill 标出的最近天体/空间站的名称；按星系懒加载，取不到的不显示 */
const celestialNames = ref(new Map<number, string>());
const nearName = (id: number | undefined): string | undefined =>
  id ? celestialNames.value.get(id) : undefined;
const loadCelestials = async (rows: { systems: number[]; locationID?: number }[]) => {
  const bySystem = new Map<number, number[]>();
  for (const row of rows) {
    const system = row.systems[0];
    if (system === undefined || !row.locationID || celestialNames.value.has(row.locationID)) continue;
    bySystem.set(system, [...(bySystem.get(system) ?? []), row.locationID]);
  }
  for (const [system, ids] of bySystem) {
    const found = await resolveCelestialNames(system, ids);
    if (found.size) celestialNames.value = new Map([...celestialNames.value, ...found]);
  }
};

const seedUnit = computed(() => {
  const engagement = result.value?.engagements.find((e) => e.id === seedEngagementId.value);
  return engagement ? unitOfEngagement(engagement) : undefined;
});
const seedAnalysis = computed(() =>
  seedUnit.value ? analyzeKills(seedUnit.value.kills) : undefined,
);
const seedSides = computed(() =>
  (seedAnalysis.value?.sides ?? []).map((side, index) => ({
    id: side.id,
    label:
      i18n.t('br.detail.side', { n: index + 1 }) +
      ': ' +
      side.parties.slice(0, 2).map(partyName).join(', '),
  })),
);
const oursParties = computed(
  () => seedAnalysis.value?.sides.find((side) => side.id === ourSideId.value)?.parties ?? [],
);

/** 某一层的全部单元；遭遇层在有战斗展开结果时，就是这些战斗里的遭遇 */
const unitsOfLevel = (which: BattleLevel): BattleUnit[] =>
  which === 'operation'
    ? (opExpansion.value?.operations ?? [])
    : which === 'battle'
      ? (expansion.value?.battles ?? opExpansion.value?.battles ?? [])
      : expansion.value
        ? expansion.value.battles.flatMap((battle) => battle.children ?? [])
        : (result.value?.engagements ?? []).map(unitOfEngagement);
const unitList = computed<BattleUnit[]>(() => unitsOfLevel(level.value));

/** 从"包含的遭遇/战斗"表跳到对应那一层的对应项 */
let pendingSelect: number | undefined;
const openChild = (child: ChildRow) => {
  if (!unitsOfLevel(child.level).some((unit) => unit.id === child.id)) return;
  pendingSelect = child.id;
  if (level.value === child.level) {
    selectedId.value = child.id;
    pendingSelect = undefined;
  } else {
    level.value = child.level;
  }
};
const units = computed(() =>
  unitList.value.map((unit) => ({
    unit,
    isk: unit.kills.reduce((sum, kill) => sum + (kill.zkb?.totalValue ?? kill.iskValue), 0),
  })),
);
const unitKey = (unit: BattleUnit) => `${unit.level}:${unit.id}`;
const currentUnit = computed(() => unitList.value.find((unit) => unit.id === selectedId.value));
/** 落单方按近期击杀的推断结果，按 层级:单元 保存；空表示查过但证据不足 */
const loneEvidence = ref(new Map<string, Map<PartyKey, LoneEvidence>>());
const lookingUpLone = ref(false);
const current = computed(() => {
  const unit = currentUnit.value;
  if (!unit) return undefined;
  const override = manual.value.get(unitKey(unit));
  let analysis;
  if (unit.level === 'operation' && !override) {
    analysis = analyzeOperation(unit, new Set(oursParties.value));
  } else if (!override && loneEvidence.value.get(unitKey(unit))?.size) {
    const assignment = new Map(clusterSides(unit.kills).assignment);
    for (const [party, evidence] of loneEvidence.value.get(unitKey(unit))!) {
      assignment.set(party, evidence.sideId);
    }
    analysis = analyzeKills(unit.kills, assignment);
  } else {
    analysis = analyzeKills(unit.kills, override);
  }
  return { unit: { ...unit, kills: analysis.kills }, analysis };
});
const inferredParties = computed(() => {
  const unit = currentUnit.value;
  return unit && !manual.value.has(unitKey(unit))
    ? (loneEvidence.value.get(unitKey(unit)) ?? new Map<PartyKey, LoneEvidence>())
    : new Map<PartyKey, LoneEvidence>();
});

/** 本级别里有看不出站哪边的落单方时，查它自己的近期击杀（每个单元只查一次） */
watch(
  currentUnit,
  async (unit) => {
    if (!unit || unit.level === 'operation') return;
    const key = unitKey(unit);
    if (loneEvidence.value.has(key) || manual.value.has(key)) return;
    loneEvidence.value.set(key, new Map());
    const clustering = clusterSides(unit.kills);
    if (!findLoneParties(unit.kills, clustering).length) return;
    lookingUpLone.value = true;
    try {
      const middle = (Date.parse(unit.startedAt) + Date.parse(unit.endedAt)) / 2;
      const found = await inferLoneParties(killSource, {
        kills: unit.kills,
        clustering,
        atMs: middle,
      });
      loneEvidence.value = new Map(loneEvidence.value).set(key, found);
    } finally {
      lookingUpLone.value = false;
    }
  },
  { immediate: true },
);
const isManual = computed(
  () => !!currentUnit.value && manual.value.has(unitKey(currentUnit.value)),
);

const timeline = computed(() => {
  const entry = current.value;
  if (!entry) return { bucketMs: 60_000, startMs: 0, buckets: [] };
  const span = Date.parse(entry.unit.endedAt) - Date.parse(entry.unit.startedAt);
  const bucketMs = Math.max(1, Math.ceil(span / 120 / 60_000)) * 60_000;
  return buildTimeline(entry.unit.kills, entry.analysis.assignment, bucketMs);
});

/** 分享图用的图标地址（和页面上的小图标同一个图片服务） */
const iconUrl = (category: 'alliances' | 'corporations' | 'types', id: number): string | undefined => {
  try {
    return getImageUrl({ category, id, size: 64 });
  } catch {
    return undefined;
  }
};

const sharing = ref(false);
const shareStatus = ref('');
const copyShare = async () => {
  const entry = current.value;
  if (!entry) return;
  sharing.value = true;
  shareStatus.value = '';
  try {
    const { unit, analysis } = entry;
    const spanMs = Date.parse(unit.endedAt) - Date.parse(unit.startedAt);
    const durationSeconds = Math.max(60, spanMs / 1000);
    const hours = Math.floor(durationSeconds / 3600);
    const minutes = Math.round((durationSeconds % 3600) / 60);
    const model = buildShareModel({
      title: systemList(unit.systems),
      subtitle: `${i18n.t(`br.level.${unit.level}`)} · ${i18n.t('br.share.range', {
        start: formatUtc(Date.parse(unit.startedAt)),
        end: formatUtc(Date.parse(unit.endedAt)),
      })}`,
      metrics: [
        { label: i18n.t('br.share.iskLost'), value: formatCompactPrice(analysis.iskTotal) },
        {
          label: i18n.t('br.team.shipsLost'),
          value: String(rows.value.reduce((sum, row) => sum + row.stats.shipsLost, 0)),
        },
        { label: i18n.t('br.cols.pilots'), value: String(totalPilots.value) },
        {
          label: i18n.t('br.share.duration'),
          value: hours ? `${hours}h ${minutes}m` : `${Math.max(1, minutes)}m`,
        },
      ],
      labels: {
        pilots: i18n.t('br.cols.pilots'),
        shipsLost: i18n.t('br.team.shipsLost'),
        iskKilled: i18n.t('br.cols.iskKilled'),
        kills: i18n.t('br.cols.kills'),
        iskLost: i18n.t('br.cols.iskLost'),
        efficiency: i18n.t('br.cols.efficiency'),
        damage: i18n.t('br.team.damage'),
        lostValue: i18n.t('br.pilots.lostValue'),
        morePeople: (count) => i18n.t('br.share.morePeople', { count }),
        morePilots: (count) => i18n.t('br.share.morePilots', { count }),
      },
      rows: rows.value.map((row) => {
        const data = pilotData.value.get(row.id);
        return {
          id: row.id,
          label: row.label,
          stats: row.stats,
          damage: data?.damage ?? 0,
          groups: (data?.groups ?? []).map((group) => ({
            icon: iconUrl(partyCategory(group.party), partyId(group.party)),
            name: groupParts(row.id, group.party).main,
            sub: groupParts(row.id, group.party).sub,
            pilots: group.pilots,
          })),
          pilots:
            listMode.value === 'ship'
              ? (data?.ships ?? []).map((ship) => ({
                  name: shipName(ship.shipTypeID),
                  badgeUrl: techOf(ship.shipTypeID)
                    ? getBadgeUrls(`meta-${techOf(ship.shipTypeID)}`)[0]
                    : undefined,
                  badgeText: techOf(ship.shipTypeID)
                    ? i18n.t(`br.tech.${techOf(ship.shipTypeID)}`)
                    : undefined,
                  shipName: '',
                  shipIcon: iconUrl('types', ship.shipTypeID),
                  org: i18n.t('br.share.shipPilots', { count: ship.pilots }),
                  lostValue: ship.lostValue,
                  losses: ship.losses,
                  damage: ship.damage,
                }))
              : (data?.pilots ?? []).map((pilot) => ({
            name: characterName(pilot.characterID),
            shipName: shipName(pilot.ships[0] ?? 0) + (pilot.ships.length > 1 ? ` +${pilot.ships.length - 1}` : ''),
            shipIcon: iconUrl('types', pilot.ships[0] ?? 0),
            corpIcon: pilot.corporationID ? iconUrl('corporations', pilot.corporationID) : undefined,
            allianceIcon: pilot.allianceID ? iconUrl('alliances', pilot.allianceID) : undefined,
            org: orgText(pilot),
            lostValue: pilot.lostValue,
            losses: pilot.losses,
            damage: pilot.damage,
          })),
        };
      }),
      footer: i18n.t('br.share.footer'),
      formatIsk: formatCompactPrice,
      formatDamage,
    });
    const blob = await canvasToBlob(await renderShareCanvas(model));
    if (await copyImageBlob(blob)) {
      shareStatus.value = i18n.t('br.share.copied');
    } else {
      downloadBlob(blob, `battle-report-${unit.id}.png`);
      shareStatus.value = i18n.t('br.share.downloaded');
    }
  } catch {
    shareStatus.value = i18n.t('br.share.failed');
  } finally {
    sharing.value = false;
  }
};

/** 下拉里的"新建一方"：落到下一个没用过的 side-N */
const NEW_SIDE = '__new';
const nextSideId = (assignment: ReadonlyMap<PartyKey, string>): string => {
  let max = 0;
  for (const id of assignment.values()) {
    const n = /^side-(\d+)$/.exec(id)?.[1];
    if (n) max = Math.max(max, Number(n));
  }
  return `side-${max + 1}`;
};
const moveParty = (party: PartyKey, target: string) => {
  const entry = current.value;
  if (!entry) return;
  const next = new Map(entry.analysis.assignment);
  const sideId = target === NEW_SIDE ? nextSideId(next) : target;
  next.set(party, sideId);
  manual.value = new Map(manual.value).set(unitKey(entry.unit), next);
};
const resetSides = () => {
  const unit = currentUnit.value;
  if (!unit) return;
  const next = new Map(manual.value);
  next.delete(unitKey(unit));
  manual.value = next;
};

const linkText = (link: UnitLink): string => {
  const kind = i18n.t(`br.links.kind.${link.kind}`, {
    jumps: link.jumps ?? 0,
    ly: (link.lightYears ?? 0).toFixed(1),
  });
  return i18n.t('br.links.line', {
    kind,
    confidence: i18n.t(`br.links.confidence.${link.confidence}`),
    overlap: Math.round(link.overlap * 100),
    gap: Math.round(link.gapMs / 60_000),
  });
};

interface Row {
  id: string;
  label: string;
  parties: string;
  partyKeys: PartyKey[];
  stats: SideStats;
  ships: { typeID: number; flown: number; lost: number }[];
}

const MAX_PARTIES = 5;
const rows = computed<Row[]>(() => {
  const entry = current.value;
  if (!entry) return [];
  const { analysis } = entry;
  const ids = [...analysis.sides.map((side) => side.id), OTHER_SIDE];
  return ids.flatMap((id, index) => {
    const stats = analysis.stats.get(id);
    if (!stats) return [];
    const parties =
      id === OTHER_SIDE
        ? analysis.other
        : (analysis.sides.find((side) => side.id === id)?.parties ?? []);
    const shown = parties.slice(0, MAX_PARTIES).map(partyName).join(', ');
    return [
      {
        id,
        label:
          id === OTHER_SIDE
            ? i18n.t('br.detail.other')
            : i18n.t('br.detail.side', { n: index + 1 }),
        parties: parties.length > MAX_PARTIES ? `${shown} +${parties.length - MAX_PARTIES}` : shown,
        partyKeys: parties,
        stats,
        ships: [...stats.ships.entries()]
          .map(([typeID, usage]) => ({ typeID, ...usage }))
          .sort((a, b) => b.flown + b.lost - (a.flown + a.lost) || a.typeID - b.typeID)
          .slice(0, 8),
      },
    ];
  });
});

const detailTab = ref('involved');
/** 「参战」和「伤害」两个标签页共用：按飞行员还是按船体统计；也写进链接，默认飞行员 */
const listMode = ref<'pilot' | 'ship'>('pilot');
const withListMode = (query: Record<string, string>): Record<string, string> =>
  listMode.value === 'ship' ? { ...query, view: 'ship' } : query;
watch(listMode, () => {
  const rest = Object.fromEntries(
    Object.entries(route.query as Record<string, string>).filter(([key]) => key !== 'view'),
  );
  router.replace({ query: withListMode(rest) }).catch(() => undefined);
});
/** 展开了多船体明细的飞行员：拨 ID:角色 ID */
const openShips = ref(new Set<string>());
const shipsKey = (sideId: string, characterID: number) => `${sideId}:${characterID}`;
const isShipsOpen = (sideId: string, characterID: number) =>
  openShips.value.has(shipsKey(sideId, characterID));
const toggleShips = (sideId: string, characterID: number) => {
  const next = new Set(openShips.value);
  const key = shipsKey(sideId, characterID);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  openShips.value = next;
};
const composition = computed(() =>
  new Map(
    rows.value.map((row) => [
      row.id,
      buildComposition(
        pilotData.value.get(row.id)?.ships ?? [],
        shipGroups.value,
        i18n.t('br.composition.unknown'),
        shipVolumes.value,
        shipTech.value,
      ),
    ]),
  ),
);
const pilotData = computed(() =>
  current.value
    ? computePilots(current.value.unit.kills, current.value.analysis.assignment)
    : new Map<string, SideDamage>(),
);
const durationMinutes = computed(() => {
  const unit = current.value?.unit;
  return unit
    ? Math.max(1, Math.round((Date.parse(unit.endedAt) - Date.parse(unit.startedAt)) / 60000))
    : 0;
});
const totalPilots = computed(() => rows.value.reduce((sum, row) => sum + row.stats.pilots, 0));
const partyCategory = (key: string) => (key.startsWith('a:') ? 'alliances' : 'corporations');
const partyId = (key: string) => Number(key.slice(2));
/** 死过的船链到那条击杀，没死过的链到 zKill 的船型页 */
const lossUrl = (killmailID: number | undefined, shipTypeID?: number): string | undefined =>
  killmailID ? zkillKillUrl(killmailID) : shipTypeID ? zkillShipUrl(shipTypeID) : undefined;
const openUrl = (url: string) => {
  window.open(url, '_blank', 'noopener,noreferrer');
};
/** 联盟下面实际出现的军团 ID */
const groupCorpIds = (sideId: string, party: string): number[] => {
  const ids = new Set<number>();
  for (const pilot of pilotData.value.get(sideId)?.pilots ?? []) {
    if (pilot.party === party && pilot.corporationID) ids.add(pilot.corporationID);
  }
  return [...ids];
};
const characterName = (id: number): string => entityNames.value.get(id) ?? String(id);
const nameOf = (id: number | undefined): string | undefined =>
  id ? (entityNames.value.get(id) ?? String(id)) : undefined;
/** 飞行员所属的联盟与军团名：联盟在前；没有联盟就只写军团 */
const orgText = (pilot: { corporationID?: number; allianceID?: number }): string =>
  [nameOf(pilot.allianceID), nameOf(pilot.corporationID)].filter(Boolean).join(' · ');
/** 一个参与方写成"联盟名 · 军团名"：联盟在前；没有联盟时军团名占联盟的位置，只写一个名字 */
const groupParts = (sideId: string, party: string): { main: string; sub: string } => {
  if (party.startsWith('c:')) return { main: partyName(party), sub: '' };
  return { main: partyName(party), sub: groupCorps(sideId, party) };
};
/** 联盟下面实际出现的军团名 */
const groupCorps = (sideId: string, party: string): string => {
  const ids = new Set<number>();
  for (const pilot of pilotData.value.get(sideId)?.pilots ?? []) {
    if (pilot.party === party && pilot.corporationID) ids.add(pilot.corporationID);
  }
  return [...ids].map((id) => nameOf(id)).join(', ');
};
const shareOf = (value: number, total: number | undefined): number =>
  total && total > 0 ? value / total : 0;
const formatDamage = (value: number): string =>
  value >= 1_000_000
    ? `${(value / 1_000_000).toFixed(2)}M`
    : value >= 1000
      ? `${(value / 1000).toFixed(1)}k`
      : String(Math.round(value));
const colorOfSide = (id: string): string => {
  const index = rows.value.findIndex((row) => row.id === id);
  return id === OTHER_SIDE ? OTHER_COLOR : sideColor(id, Math.max(0, index));
};

/** 各方累计曲线（总伤害、损失 ISK） */
const curves = computed(() =>
  current.value
    ? buildCurves(
        current.value.unit.kills,
        current.value.analysis.assignment,
        rows.value.map((row) => row.id),
      )
    : { startMs: 0, endMs: 0, bySide: new Map() },
);
const scoreCurve = ref<'isk' | 'points'>('isk');
const timelineMetric = ref<'isk' | 'points'>('isk');
const formatPoints = (value: number): string => String(Math.round(value));
const curveSeries = (kind: 'damage' | 'isk' | 'points') =>
  new Map([...curves.value.bySide].map(([id, c]) => [id, c[kind]]));

const sideLabels = computed(() => Object.fromEntries(rows.value.map((row) => [row.id, row.label])));
const killList = computed(() =>
  current.value ? buildKillList(current.value.unit.kills, current.value.analysis.assignment) : [],
);

const timelineKills = computed<TimelineKill[]>(() =>
  killList.value.map((row) => ({
    id: row.killmailID,
    time: row.time,
    shipTypeID: row.shipTypeID,
    url: row.url,
    color: row.sideId ? colorOfSide(row.sideId) : OTHER_COLOR,
    title: `${formatUtc(Date.parse(row.time))} · ${shipName(row.shipTypeID)} · ${formatCompactPrice(row.isk)}`,
  })),
);

const childList = computed(() => (current.value ? buildChildList(current.value.unit) : []));
watch(childList, (list) => void loadCelestials(list), { immediate: true });
/** 遭遇层：这一处在哪个天体/空间站附近 */
const currentNear = computed(() => {
  const unit = current.value?.unit;
  return unit?.level === 'engagement' ? nearName(commonLocation(unit.kills)) : undefined;
});
watch(
  current,
  (entry) => {
    if (entry?.unit.level !== 'engagement') return;
    void loadCelestials([{ systems: entry.unit.systems, locationID: commonLocation(entry.unit.kills) }]);
  },
  { immediate: true },
);
const AU_KM = 149_597_871;
const formatDistance = (km: number): string =>
  km >= 1_000_000 ? `${(km / AU_KM).toFixed(1)} AU` : `${km.toLocaleString()} km`;
const childDuration = (child: ChildRow): string => {
  const minutes = Math.round((Date.parse(child.endedAt) - Date.parse(child.startedAt)) / 60000);
  return minutes > 0 ? ` +${minutes}m` : '';
};

const sideOptions = computed(() => rows.value.map((row) => ({ id: row.id, label: row.label })));

const loadLabels = async (unitKills: BattleUnit['kills'], systems: number[]) => {
  const ids = [...entityIdsOf(unitKills), ...characterIdsOf(unitKills)];
  const [names, rowsList] = await Promise.all([
    resolveEntityNames(ids),
    Promise.all(systems.map((id) => getSystemRow(id).catch(() => undefined))),
  ]);
  entityNames.value = new Map([...entityNames.value, ...names]);
  for (const row of rowsList) {
    if (row) systemRows.value.set(row[0], row);
  }
  systemRows.value = new Map(systemRows.value);
};

watch(
  current,
  async (entry) => {
    if (!entry) return;
    const typeIDs = new Set<number>();
    for (const stats of entry.analysis.stats.values()) {
      for (const id of stats.ships.keys()) typeIDs.add(id);
    }
    for (const kill of entry.unit.kills) typeIDs.add(kill.victim.shipTypeID);
    const missing = [...typeIDs].filter((id) => !shipNames.value.has(id));
    const types = await Promise.all(missing.map((id) => getType(id).catch(() => undefined)));
    const next = new Map(shipNames.value);
    for (const type of types) {
      if (type) next.set(type.typeID, pickLocale(type.name, lang.value));
    }
    shipNames.value = next;
    const groupIDs = new Map<number, number>();
    const needGroups = [...typeIDs].filter((id) => !shipGroups.value.has(id));
    const groupTypes = await Promise.all(needGroups.map((id) => getType(id).catch(() => undefined)));
    const nextVolumes = new Map(shipVolumes.value);
    for (const type of groupTypes) {
      if (!type) continue;
      groupIDs.set(type.typeID, type.groupID);
      nextVolumes.set(type.typeID, type.volume ?? 0);
    }
    shipVolumes.value = nextVolumes;
    const groupRows = new Map(
      await Promise.all(
        [...new Set(groupIDs.values())].map(
          async (id) => [id, await getGroup(id).catch(() => undefined)] as const,
        ),
      ),
    );
    const nextGroups = new Map(shipGroups.value);
    for (const [typeID, groupID] of groupIDs) {
      const row = groupRows.get(groupID);
      if (row) nextGroups.set(typeID, { groupID, name: pickLocale(row.name, lang.value) });
    }
    shipGroups.value = nextGroups;
  },
  { immediate: true },
);

const expand = async () => {
  const found = result.value;
  const seedId = seedEngagementId.value;
  const seedEngagement = found?.engagements.find((engagement) => engagement.id === seedId);
  if (!seedEngagement || seedId === undefined) return;
  if (rangeExpansion.value) {
    expansion.value = rangeExpansion.value;
    expansionSeed.value = seedId;
    selectedId.value = rangeExpansion.value.selectedID;
    return;
  }
  if (expansion.value && expansionSeed.value === seedId) {
    selectedId.value = expansion.value.selectedID;
    return;
  }
  expanding.value = true;
  expandError.value = '';
  try {
    const seed = unitOfEngagement(seedEngagement);
    const focusKillIDs = (zkbTarget ?? []).flatMap((t) => (t.focusKillID ? [t.focusKillID] : []));
    const extraKillsFound = (found?.engagements ?? [])
      .filter((engagement) => engagement.id !== seedId)
      .flatMap((engagement) => engagement.kills)
      .filter((kill) => focusKillIDs.includes(kill.killmailID));
    const expanded = await expandBattles(
      killSource,
      {
        seed,
        kills: seed.kills,
        marginMs: 30 * 60_000,
        focusKillID: focusKillIDs[0],
        focusKillIDs,
        extraKills: extraKillsFound,
      },
      loadTopology,
    );
    expansion.value = expanded;
    expansionSeed.value = seedId;
    selectedId.value = expanded.selectedID;
    await loadLabels(expanded.kills, [
      ...new Set(expanded.kills.map((kill) => kill.solarSystemID)),
    ]);
    scheduleZkbRefresh();
  } catch (caught) {
    expandError.value = i18n.t('br.errors.trackFailed', { message: (caught as Error).message });
    level.value = 'engagement';
  } finally {
    expanding.value = false;
  }
};

const expandOperation = async () => {
  const seed = seedUnit.value;
  if (!seed || !oursParties.value.length) return;
  const key = `${seed.id}:${ourSideId.value}`;
  if (opExpansion.value && opKey.value === key) {
    selectedId.value = opExpansion.value.selectedID;
    return;
  }
  expanding.value = true;
  expandError.value = '';
  try {
    const expanded = await expandOperations(
      killSource,
      { seed, ours: oursParties.value, marginMs: 3 * 3_600_000 },
      loadTopology,
    );
    opExpansion.value = expanded;
    opKey.value = key;
    selectedId.value = expanded.selectedID;
    await loadLabels(expanded.kills, [
      ...new Set(expanded.kills.map((kill) => kill.solarSystemID)),
    ]);
    scheduleZkbRefresh();
  } catch (caught) {
    expandError.value = i18n.t('br.errors.trackFailed', { message: (caught as Error).message });
    level.value = 'engagement';
  } finally {
    expanding.value = false;
  }
};

watch(level, async (value) => {
  if (value === 'battle') {
    await expand();
    if (pendingSelect !== undefined && unitsOfLevel('battle').some((u) => u.id === pendingSelect)) {
      selectedId.value = pendingSelect;
    }
  } else if (value === 'operation') {
    await expandOperation();
  } else {
    selectedId.value = pendingSelect ?? seedEngagementId.value;
  }
  pendingSelect = undefined;
});
watch(ourSideId, async () => {
  if (level.value === 'operation') await expandOperation();
});
watch(selectedId, (id) => {
  // 只有第一次查询里的遭遇能当战斗层的起点；战斗里新聚出来的遭遇不行
  if (level.value === 'engagement' && result.value?.engagements.some((e) => e.id === id)) {
    seedEngagementId.value = id;
  }
});

/**
 * 后端还在向 zKill 补点数、价值、NPC/Solo/Awox 的击杀数：这些数据是后端懒加载的，
 * 补完之前先按已有的数据显示，隔一阵静默地重新读一遍（浏览器不访问 zKill）。
 */
const zkbPending = ref(0);
const ZKB_POLL_MS = 20_000;
const ZKB_MAX_POLLS = 45;
interface DiscoverTarget {
  systemID: number;
  atMs: number;
  focusKillID?: number;
}
let zkbTarget: DiscoverTarget[] | undefined;
let zkbTimer: ReturnType<typeof setTimeout> | undefined;
let zkbPolls = 0;

const stopZkbRefresh = () => {
  if (zkbTimer) clearTimeout(zkbTimer);
  zkbTimer = undefined;
  zkbPending.value = 0;
};

const scheduleZkbRefresh = () => {
  if (zkbTimer) clearTimeout(zkbTimer);
  zkbTimer = undefined;
  zkbPending.value = killSource.zkbPending();
  if (zkbPending.value <= 0 || zkbPolls >= ZKB_MAX_POLLS || !zkbTarget) return;
  zkbTimer = setTimeout(async () => {
    zkbTimer = undefined;
    zkbPolls += 1;
    const target = zkbTarget;
    if (!target || loading.value || expanding.value) {
      scheduleZkbRefresh();
      return;
    }
    try {
      const found = await discoverAll(killSource, target);
      if (zkbTarget !== target) return;
      const keep = selectedId.value;
      result.value = found;
      if (level.value === 'battle' && expansion.value) {
        expansion.value = null;
        await expand();
      } else if (level.value === 'operation' && opExpansion.value) {
        opExpansion.value = null;
        opKey.value = '';
        await expandOperation();
      }
      const stillThere = unitList.value.some((unit) => unit.id === keep);
      if (keep !== undefined && stillThere) selectedId.value = keep;
    } catch {
      // 静默刷新失败就保留现有数据，下一轮再试
    }
    scheduleZkbRefresh();
  }, ZKB_POLL_MS);
};

onBeforeUnmount(() => {
  zkbTarget = undefined;
  stopZkbRefresh();
});

/** 星系 + 时间区间：直接统计这些星系在区间里的全部击杀 */
const runRange = async () => {
  const fromMs = parseUtcTime(fromText.value);
  const toMs = parseUtcTime(toText.value);
  if (!systemIDs.value.length) {
    error.value = i18n.t('br.errors.noSystem');
    return;
  }
  if (fromMs === undefined || toMs === undefined) {
    error.value = i18n.t('br.errors.badTime');
    return;
  }
  if (toMs <= fromMs || toMs - fromMs > MAX_RANGE_MS) {
    error.value = i18n.t('br.errors.badRange');
    return;
  }
  loading.value = true;
  const found = await discoverRange(killSource, systemIDs.value, fromMs, Math.min(toMs, Date.now()));
  await presentRange(found, systemIDs.value, {
    systems: systemIDs.value.join(','),
    from: fromText.value.trim(),
    to: toText.value.trim(),
  });
};

/** 战役：一方视角（可选对手）、一段时间、全宇宙 */
const runCampaign = async () => {
  const fromMs = parseUtcTime(fromText.value);
  const toMs = parseUtcTime(toText.value);
  if (!partyText.value.trim()) {
    error.value = i18n.t('br.errors.noParty');
    return;
  }
  if (fromMs === undefined || toMs === undefined) {
    error.value = i18n.t('br.errors.badTime');
    return;
  }
  if (toMs <= fromMs || toMs - fromMs > MAX_RANGE_MS) {
    error.value = i18n.t('br.errors.badRange');
    return;
  }
  loading.value = true;
  const party = await resolveOrganization(partyText.value);
  if (!party) {
    error.value = i18n.t('br.errors.partyNotFound', { name: partyText.value.trim() });
    return;
  }
  let opponent: Awaited<ReturnType<typeof resolveOrganization>>;
  if (opponentText.value.trim()) {
    opponent = await resolveOrganization(opponentText.value);
    if (!opponent) {
      error.value = i18n.t('br.errors.partyNotFound', { name: opponentText.value.trim() });
      return;
    }
  }
  rememberOrg(party.name);
  partyText.value = party.name;
  if (opponent) {
    rememberOrg(opponent.name);
    opponentText.value = opponent.name;
  }
  const found = await discoverCampaign(killSource, party, opponent, fromMs, Math.min(toMs, Date.now()));
  const key = (o: { type: string; id: number }) => `${o.type === 'allianceID' ? 'a' : 'c'}:${o.id}`;
  await presentRange(found, [], {
    campaign: key(party),
    ...(opponent ? { vs: key(opponent) } : {}),
    from: fromText.value.trim(),
    to: toText.value.trim(),
  });
  entityNames.value = new Map([
    ...entityNames.value,
    [party.id, party.name],
    ...(opponent ? [[opponent.id, opponent.name] as [number, string]] : []),
  ]);
};

/** 区间模式和战役模式共用：结果摆成"区间汇总 + 各处遭遇" */
const presentRange = async (
  found: DiscoverResult,
  systems: number[],
  query: Record<string, string>,
) => {
  const fromMs = found.fromMs;
  const toMs = found.toMs;
  result.value = found;
  expansion.value = null;
  expansionSeed.value = undefined;
  opExpansion.value = null;
  opKey.value = '';
  ourSideId.value = 'side-1';
  expandError.value = '';
  manual.value = new Map();
  searchedSystem.value = systems[0] ?? found.kills[0]?.solarSystemID ?? 0;
  seedEngagementId.value = found.selectedID;
  selectedId.value = found.selectedID;
  zkbTarget = undefined;
  if (found.kills.length) {
    const unit = unitOfRange(found.engagements, found.kills);
    rangeExpansion.value = {
      kills: found.kills,
      battles: [unit],
      selectedID: unit.id,
      fromMs,
      toMs,
      tracked: [],
    };
    level.value = 'battle';
    expansion.value = rangeExpansion.value;
    expansionSeed.value = found.selectedID;
    selectedId.value = unit.id;
  } else {
    rangeExpansion.value = null;
    level.value = 'engagement';
  }
  rangeNote.value = found.kills.length >= RANGE_MANY ? i18n.t('br.status.manyKills', { count: found.kills.length }) : '';
  await loadLabels(found.kills, [...new Set([...systems, ...found.kills.map((k) => k.solarSystemID)])]);
  router.replace({ query: withListMode(query) }).catch(() => undefined);
};

const run = async () => {
  stopZkbRefresh();
  zkbPolls = 0;
  error.value = '';
  let targets: DiscoverTarget[];
  let query: Record<string, string>;
  try {
    if (mode.value === 'kill') {
      const killID = parseKillInput(killText.value);
      if (!killID) {
        error.value = i18n.t('br.errors.badKill');
        return;
      }
      loading.value = true;
      const [kill] = await killSource.getKillmails({ entity: { type: 'killID', id: killID } });
      if (!kill) {
        error.value = i18n.t('br.errors.notFound');
        loading.value = false;
        return;
      }
      targets = [{ systemID: kill.solarSystemID, atMs: Date.parse(kill.time), focusKillID: killID }];
      for (const extraID of extraKills.value) {
        const [extra] = await killSource.getKillmails({ entity: { type: 'killID', id: extraID } });
        if (extra) {
          targets.push({
            systemID: extra.solarSystemID,
            atMs: Date.parse(extra.time),
            focusKillID: extraID,
          });
        }
      }
      query = { kill: String(killID) };
      if (extraKills.value.length) query.kills = extraKills.value.join(',');
    } else if (mode.value === 'campaign') {
      await runCampaign();
      return;
    } else {
      await runRange();
      return;
    }
    rangeExpansion.value = null;
    const target = targets[0]!;
    const found = await discoverAll(killSource, targets);
    result.value = found;
    const wanted: BattleLevel = mode.value === 'kill' ? 'battle' : 'engagement';
    const levelChanged = level.value !== wanted;
    level.value = wanted;
    expansion.value = null;
    expansionSeed.value = undefined;
    opExpansion.value = null;
    opKey.value = '';
    ourSideId.value = 'side-1';
    expandError.value = '';
    manual.value = new Map();
    searchedSystem.value = target.systemID;
    seedEngagementId.value = found.selectedID;
    selectedId.value = found.selectedID;
    await loadLabels(found.kills, [...new Set(targets.map((t) => t.systemID))]);
    router.replace({ query: withListMode(query) }).catch(() => undefined);
    zkbTarget = targets;
    scheduleZkbRefresh();
    // 层级没变时 watch 不会触发，默认的战斗层要自己展开一次
    if (wanted === 'battle' && !levelChanged) await expand();
  } catch (caught) {
    error.value = i18n.t('br.errors.failed', { message: (caught as Error).message });
  } finally {
    loading.value = false;
  }
};

onMounted(async () => {
  if (route.query.view === 'ship') listMode.value = 'ship';
  const { kill, system, time } = route.query;
  if (typeof kill === 'string') {
    mode.value = 'kill';
    killText.value = kill;
    const more = typeof route.query.kills === 'string' ? route.query.kills : '';
    extraKills.value = more
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    await run();
  } else if (typeof route.query.campaign === 'string') {
    mode.value = 'campaign';
    const organizationLink = (value: string) =>
      `${value.startsWith('a:') ? '/alliance/' : '/corporation/'}${value.slice(2)}`;
    partyText.value = organizationLink(route.query.campaign);
    if (typeof route.query.vs === 'string') opponentText.value = organizationLink(route.query.vs);
    fromText.value = typeof route.query.from === 'string' ? route.query.from : '';
    toText.value = typeof route.query.to === 'string' ? route.query.to : '';
    await run();
  } else if (typeof route.query.systems === 'string' || typeof system === 'string') {
    mode.value = 'system';
    const ids = (typeof route.query.systems === 'string' ? route.query.systems : String(system))
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    if (!ids.length) return;
    const rows = await Promise.all(ids.map((id) => getSystemRow(id).catch(() => undefined)));
    for (const row of rows) {
      if (row) systemRows.value.set(row[0], row);
    }
    systemRows.value = new Map(systemRows.value);
    systemSearchRows.value = rows.filter((row): row is SdeSystemSearchRow => !!row);
    systemIDs.value = ids;
    if (typeof route.query.from === 'string' && typeof route.query.to === 'string') {
      fromText.value = route.query.from;
      toText.value = route.query.to;
    } else if (typeof time === 'string') {
      // 旧链接：单个时间点，取前后各一小时
      const at = parseUtcTime(time);
      if (at === undefined) return;
      fromText.value = formatUtc(at - 3_600_000);
      toText.value = formatUtc(at + 3_600_000);
    } else {
      return;
    }
    await run();
  }
});
</script>

<style scoped>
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
.br-arrow {
  padding: 0 var(--s2);
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}
.br-arrow {
  font-size: var(--t-sm);
}
.br-arrow:hover:not(:disabled),
.br-chip button:hover {
  color: var(--accent, #f0a830);
}
.br-arrow:disabled {
  opacity: 0.3;
  cursor: default;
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
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
  gap: var(--s5);
  align-items: start;
}
.br-team {
  min-width: 0;
  padding: var(--s4);
  border: 1px solid var(--line);
  border-top: 3px solid var(--side);
  border-radius: var(--radius);
  background: var(--panel);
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
</style>
