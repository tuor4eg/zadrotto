"use client"

import { useState } from "react"

import { MediaBrowserCreatorSelect } from "@/components/admin/media-browser-creator-select"
import { SearchableFranchiseSelect } from "@/components/ui/searchable-franchise-select"
import { Label, Select } from "@/components/ui/form"

type MechanicOption = {
  code: string
  label: string
  params: { code: string; label: string; type: "mediaType" | "series" | "tag" | "creator" }[]
}

type SeriesOption = {
  id: number
  originalTitle: string | null
  title: string
}

function SeriesFilterField({
  id,
  initialValue,
  locked,
  name,
  series,
}: {
  id: string
  initialValue: string
  locked: boolean
  name: string
  series: SeriesOption[]
}) {
  const [value, setValue] = useState(initialValue)
  const selected = series.find((item) => String(item.id) === (locked ? initialValue : value))

  if (locked) {
    return <p className="text-sm text-stone-700">{selected?.title ?? "Без фильтра"}</p>
  }

  return (
    <SearchableFranchiseSelect
      emptyLabel="Без фильтра"
      id={id}
      name={name}
      options={series}
      value={value}
      onChange={setValue}
    />
  )
}

type CreatorFilterProps = {
  initialCreator?: { id: number; slug: string; name: string }
  roles: { id: number; name: string }[]
  initialParams: Record<string, unknown>
  conditionLocked?: boolean
}

function CreatorFilterField({ initialCreator, roles, initialParams, conditionLocked }: CreatorFilterProps) {
  const [creatorId, setCreatorId] = useState(String(initialParams.creatorId ?? ""))
  const roleIds = Array.isArray(initialParams.creatorRoleIds) ? initialParams.creatorRoleIds : []
  const isInitial = creatorId === String(initialParams.creatorId)
  return <>
    {conditionLocked ? <p>{initialCreator?.name ?? "Без фильтра"}</p> : <>
      <input type="hidden" name="creatorId" value={creatorId} />
      <MediaBrowserCreatorSelect endpoint="/api/admin/media-browser" variant="admin"
        id="achievement-param-creatorId" value={creatorId} onChange={setCreatorId}
        initialCreator={initialCreator} />
    </>}
    {creatorId && <>
      <fieldset className="grid gap-2 text-sm">
        <legend>Роли · без выбора учитываются все</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {roles.map(role => <label key={role.id} className="flex items-center gap-2">
            <input type="checkbox" name="creatorRoleIds" value={role.id}
              defaultChecked={isInitial && roleIds.includes(role.id)} disabled={conditionLocked} />
            {role.name}
          </label>)}
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="includeAdaptations" disabled={conditionLocked}
            defaultChecked={isInitial && initialParams.includeAdaptations === true} />
          Учитывать адаптации независимо от роли
        </label>
      </fieldset>
      {conditionLocked && roleIds.map(id => <input key={id} type="hidden" name="creatorRoleIds" value={id} />)}
      {conditionLocked && initialParams.includeAdaptations === true && <input type="hidden" name="includeAdaptations" value="on" />}
    </>}
  </>
}

export function AchievementConfigurationFields({
  initialCreator, roles,
  conditionLocked = false,
  initialMechanic,
  initialParams,
  mechanics,
  mediaTypes,
  series,
  tags = [],
}: CreatorFilterProps & {
  tags?: SeriesOption[]
  initialMechanic: string
  mechanics: MechanicOption[]
  mediaTypes: { code: string; name: string }[]
  series: SeriesOption[]
}) {
  const [mechanicCode, setMechanicCode] = useState(initialMechanic)
  const mechanic = mechanics.find((item) => item.code === mechanicCode) ?? mechanics[0]

  return <>
    {conditionLocked ? <p className="text-sm text-stone-600">Механика и параметры заблокированы после первой выдачи.</p> : null}
    {conditionLocked ? <input type="hidden" name="mechanic" value={initialMechanic} /> : null}
    {conditionLocked ? mechanic?.params.map((parameter) => (
      <input key={parameter.code} type="hidden" name={parameter.code} value={String(initialParams[parameter.code] ?? "")} />
    )) : null}
    <div className="grid gap-2">
      <Label htmlFor="achievement-mechanic">Механика</Label>
      <Select
        id="achievement-mechanic"
        name="mechanic"
        value={mechanicCode}
        disabled={conditionLocked}
        onChange={(event) => setMechanicCode(event.target.value)}
      >
        {mechanics.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
      </Select>
    </div>
    {mechanic?.params.some(p => p.type === "creator") && !conditionLocked &&
      <p className="text-sm text-stone-600">Можно выбрать один фильтр — серию, создателя или тег.</p>}
    {mechanic?.params.map((parameter) => <div className="grid gap-2" key={parameter.code}>
      <Label htmlFor={`achievement-param-${parameter.code}`}>{parameter.label}</Label>
      {parameter.type === "creator" ? (
        <CreatorFilterField initialCreator={initialCreator} roles={roles}
          conditionLocked={conditionLocked} initialParams={initialParams} />
      ) : parameter.type !== "mediaType" ? (
        <SeriesFilterField
          id={`achievement-param-${parameter.code}`}
          initialValue={String(initialParams[parameter.code] ?? "")}
          locked={conditionLocked}
          name={parameter.code}
          series={parameter.type === "tag" ? tags : series}
        />
      ) : (
        <Select
          id={`achievement-param-${parameter.code}`}
          name={parameter.code}
          disabled={conditionLocked}
          defaultValue={String(initialParams[parameter.code] ?? "")}
        >
          <option value="">Без фильтра</option>
          {mediaTypes.map((option) => (
            <option key={option.code} value={option.code}>{option.name}</option>
          ))}
        </Select>
      )}
    </div>)}
  </>
}
