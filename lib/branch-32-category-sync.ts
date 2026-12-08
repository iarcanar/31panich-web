import type { CatalogCategory, CatalogMeasure, CatalogUnits } from "./branch-32-catalog-types"

export function identifyCategoryUnits(category: CatalogCategory): CatalogCategory {
  return {
    ...category,
    units: {
      ...category.units,
      sales: category.units.sales.map((sale, index) => ({ ...sale, templateId: sale.templateId ?? category.id + "-" + (index + 1) })),
    },
  }
}

function sameMeasure(left: CatalogMeasure, right: CatalogMeasure) {
  return left.unit === right.unit && Number(left.quantity) === Number(right.quantity)
}

export function syncCategoryUnits(current: CatalogUnits, previous: CatalogUnits, next: CatalogUnits, baseLocked = false): CatalogUnits {
  if (current.stockKind !== previous.stockKind || current.stockUnit !== previous.stockUnit) return current

  const purchaseFollows = sameMeasure(current.purchase, previous.purchase)
  const replacements = current.sales.map((sale) => {
    const old = previous.sales.find((candidate) => sameMeasure(sale, candidate))
    return old && next.sales.find((candidate) => candidate.templateId === old.templateId)
  })
  const baseChanged = previous.stockKind !== next.stockKind || previous.stockUnit !== next.stockUnit
  if (baseChanged && (baseLocked || !purchaseFollows || current.sales.length !== previous.sales.length || replacements.some((sale) => !sale))) return current

  const sales = current.sales.map((sale, index) => {
    const replacement = replacements[index]
    if (!replacement || sameMeasure(sale, replacement)) return sale
    return { ...sale, unit: replacement.unit, quantity: replacement.quantity }
  })
  const unique = new Set(sales.map(({ unit }) => unit.toLowerCase())).size === sales.length
  if (baseChanged && !unique) return current
  const purchaseChanged = purchaseFollows && !sameMeasure(current.purchase, next.purchase)
  if (!baseChanged && !purchaseChanged && (!unique || sales.every((sale, index) => sale === current.sales[index]))) return current

  return {
    stockKind: next.stockKind, stockUnit: next.stockUnit,
    purchase: purchaseChanged ? next.purchase : current.purchase,
    sales: unique ? sales : current.sales,
  }
}

// Apply the same merge inside Redis so the category and product revisions commit together.
export const writeCatalogCategory = `
local prior = redis.call('HGET', KEYS[1], ARGV[1])
local previous = cjson.decode(prior or ARGV[4])
local revision = prior and previous.revision or ''
if revision ~= ARGV[2] then return {0, 0, 0} end
local next = cjson.decode(ARGV[3])
local old = previous.units
local template = next.units
local function equivalent(left, right)
  return left.unit == right.unit and tonumber(left.quantity) == tonumber(right.quantity)
end
local replacements = {}
for _, sale in ipairs(template.sales) do replacements[sale.templateId] = sale end
local base_changed = old.stockKind ~= template.stockKind or old.stockUnit ~= template.stockUnit
local function sync(product)
  local units = product.units
  if units.stockKind ~= old.stockKind or units.stockUnit ~= old.stockUnit then return false end
  if base_changed and redis.call('HEXISTS', KEYS[3], product.id) == 1 then return false end
  local follows_purchase = equivalent(units.purchase, old.purchase)
  if base_changed and (not follows_purchase or #units.sales ~= #old.sales) then return false end
  local new_sales, names = {}, {}
  local sales_changed, unique = false, true
  for i, sale in ipairs(units.sales) do
    local replacement = nil
    for j, default in ipairs(old.sales) do
      if equivalent(sale, default) then
        replacement = replacements[default.templateId or previous.id .. '-' .. j]
        break
      end
    end
    if base_changed and not replacement then return false end
    local output = sale
    if replacement and not equivalent(sale, replacement) then
      output = {}
      for key, value in pairs(sale) do output[key] = value end
      output.unit, output.quantity = replacement.unit, replacement.quantity
      sales_changed = true
    end
    local name = string.lower(output.unit)
    if names[name] then unique = false end
    names[name] = true
    new_sales[i] = output
  end
  if base_changed and not unique then return false end
  local purchase_changed = follows_purchase and not equivalent(units.purchase, template.purchase)
  if not (base_changed or purchase_changed or (unique and sales_changed)) then return false end
  if purchase_changed then units.purchase = template.purchase end
  if unique then units.sales = new_sales end
  units.stockKind, units.stockUnit = template.stockKind, template.stockUnit
  product.revision = next.revision
  return true
end
local linked, updates = 0, {}
for _, raw in ipairs(redis.call('HVALS', KEYS[2])) do
  local product = cjson.decode(raw)
  if product.categoryId == ARGV[1] then
    linked = linked + 1
    if sync(product) then updates[#updates + 1] = {product.id, cjson.encode(product)} end
  end
end
for _, update in ipairs(updates) do redis.call('HSET', KEYS[2], update[1], update[2]) end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
return {1, linked, #updates}
`
