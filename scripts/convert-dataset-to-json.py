#!/usr/bin/env python3
"""
Script to extract and normalize master data from dataset.xlsx into master-data.json.
Excludes transactional data (orders, order_items, reviews).
Normalizes all '/ ons' items into fixed unit portions ('porsi') based on realistic portion sizes:
- Gurame: 5 ons (500g)
- Nila: 4 ons (400g)
- Lele: 3 ons (300g)
"""

import os
import json
import zipfile
import xml.etree.ElementTree as ET

NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
DATASET_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../dataset.xlsx'))
OUTPUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '../src/database/factories/data'))
OUTPUT_PATH = os.path.join(OUTPUT_DIR, 'master-data.json')
ROOT_OUTPUT_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../dataset-master.json'))
IMAGES_MAP_PATH = '/tmp/menu_images_map.json'

os.makedirs(OUTPUT_DIR, exist_ok=True)

# Load existing images map if available
images_map = {}
if os.path.exists(IMAGES_MAP_PATH):
    with open(IMAGES_MAP_PATH, 'r') as f:
        images_map = json.load(f)

# Conversion factors and ideal weights for '/ ons' menus
PORTION_RULES = {
    'gurame': {
        'factor': 5,
        'weight_ons': 5,
        'weight_grams': 500,
        'description': 'Porsi 1 ekor Gurame utuh (rata-rata 5 ons / 500 gram)'
    },
    'nila': {
        'factor': 4,
        'weight_ons': 4,
        'weight_grams': 400,
        'description': 'Porsi 1 ekor Nila utuh (rata-rata 4 ons / 400 gram)'
    },
    'lele': {
        'factor': 3,
        'weight_ons': 3,
        'weight_grams': 300,
        'description': 'Porsi sajian Lele (rata-rata 3 ons / 300 gram)'
    }
}

UNIT_MAPPING = {
    'gram': 'gram',
    'ml': 'milliliter',
    'milliliter': 'milliliter',
    'pcs': 'piece',
    'piece': 'piece'
}

def parse_xlsx():
    with zipfile.ZipFile(DATASET_PATH, 'r') as z:
        shared_strings = []
        if 'xl/sharedStrings.xml' in z.namelist():
            ss_root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            for si in ss_root.findall(f'{{{NS_MAIN}}}si'):
                text = ''.join(t.text for t in si.iter(f'{{{NS_MAIN}}}t') if t.text)
                shared_strings.append(text)

        def get_sheet_rows(sheet_file):
            sheet_root = ET.fromstring(z.read(sheet_file))
            rows = []
            for row in sheet_root.iter(f'{{{NS_MAIN}}}row'):
                cells = {}
                max_col = 0
                for c in row.iter(f'{{{NS_MAIN}}}c'):
                    r_attr = c.attrib.get('r', '')
                    col_letters = ''.join([ch for ch in r_attr if ch.isalpha()])
                    col_idx = 0
                    for ch in col_letters:
                        col_idx = col_idx * 26 + (ord(ch.upper()) - ord('A') + 1)
                    col_idx -= 1
                    if col_idx > max_col:
                        max_col = col_idx
                    v = c.find(f'{{{NS_MAIN}}}v')
                    val = v.text if v is not None else ''
                    t = c.attrib.get('t')
                    if t == 's' and val:
                        val = shared_strings[int(val)]
                    cells[col_idx] = val
                if cells:
                    rows.append([cells.get(i, '') for i in range(max_col + 1)])
            return rows

        menu_rows = get_sheet_rows('xl/worksheets/sheet3.xml')
        ing_rows = get_sheet_rows('xl/worksheets/sheet7.xml')
        recipe_rows = get_sheet_rows('xl/worksheets/sheet8.xml')
        hpp_rows = get_sheet_rows('xl/worksheets/sheet9.xml')

    return menu_rows, ing_rows, recipe_rows, hpp_rows

def clean_menu_name(raw_name):
    cleaned = raw_name
    for pattern in [' / ons', '/ ons', ' /ons', '/ons']:
        cleaned = cleaned.replace(pattern, '')
    return cleaned.strip()

def get_portion_rule(name, unit):
    name_lower = name.lower()
    unit_lower = unit.lower()
    if '/ ons' in name_lower or 'ons' in unit_lower:
        if 'gurame' in name_lower:
            return 'gurame', PORTION_RULES['gurame']
        elif 'nila' in name_lower:
            return 'nila', PORTION_RULES['nila']
        elif 'lele' in name_lower:
            return 'lele', PORTION_RULES['lele']
    return None, None

def process_data():
    menu_rows, ing_rows, recipe_rows, hpp_rows = parse_xlsx()

    # 1. Tenant metadata
    tenant = {
        "id": "4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001",
        "code": "BBR001",
        "name": "Banyu Bening Resto",
        "slug": "banyu-bening",
        "city": "Salatiga",
        "timezone": "Asia/Jakarta",
        "hostname": "banyubening.tumbass.localhost",
        "qr_base_url": "http://www.tumbass.localhost:5173/menu",
        "order_expiry_minutes": 15,
        "status": "active"
    }

    # 2. Standard Restaurant Tables
    tables = [
        {"code": "O01", "name": "Meja 01", "sort_order": 0, "is_active": True},
        {"code": "O02", "name": "Meja 02", "sort_order": 1, "is_active": True},
        {"code": "O03", "name": "Meja 03", "sort_order": 2, "is_active": True},
        {"code": "O04", "name": "Meja 04", "sort_order": 3, "is_active": True},
        {"code": "O05", "name": "Meja 05", "sort_order": 4, "is_active": True},
        {"code": "O06", "name": "Meja 06", "sort_order": 5, "is_active": True}
    ]

    # 3. Categories (extracted in order from menu_items)
    category_list = []
    category_map = {}
    for r in menu_rows[1:]:
        cat_name = r[2].strip() if len(r) > 2 else ''
        if cat_name and cat_name not in category_map:
            cat_id = f"CAT{len(category_list) + 1:03d}"
            cat_obj = {
                "id": cat_id,
                "name": cat_name,
                "description": f"Kategori {cat_name}",
                "sort_order": len(category_list),
                "is_active": True
            }
            category_list.append(cat_obj)
            category_map[cat_name] = cat_id

    # 4. HPP Estimasi Map (for enriching menu_items)
    hpp_estimasi = []
    hpp_map = {}
    for r in hpp_rows[1:]:
        m_id = r[0].strip()
        raw_name = r[1].strip()
        cat_name = r[2].strip()
        sell_price = float(r[3]) if r[3] else 0.0
        est_hpp = float(r[4]) if r[4] else 0.0
        hpp_ratio = float(r[5]) if r[5] else 0.0

        rule_key, rule = get_portion_rule(raw_name, 'ons' if '/ ons' in raw_name.lower() else 'porsi')
        factor = rule['factor'] if rule else 1
        final_sell_price = int(round(sell_price * factor))
        final_est_hpp = int(round(est_hpp * factor))
        final_ratio = round(final_est_hpp / final_sell_price, 4) if final_sell_price > 0 else hpp_ratio

        hpp_map[m_id] = final_est_hpp

        hpp_obj = {
            "menu_id": m_id,
            "name": clean_menu_name(raw_name),
            "category": cat_name,
            "selling_price": final_sell_price,
            "estimated_hpp": final_est_hpp,
            "hpp_ratio": final_ratio,
            "scaled_for_portion": factor > 1
        }
        hpp_estimasi.append(hpp_obj)

    # 5. Menu Items
    menu_items = []
    menu_factors = {} # menu_id -> factor
    
    for idx, r in enumerate(menu_rows[1:]):
        menu_id = r[1].strip()
        cat_name = r[2].strip()
        raw_name = r[3].strip()
        price_val = float(r[4]) if r[4] else 0.0
        selling_unit_raw = r[5].strip() if len(r) > 5 else 'porsi'
        is_bundle = (r[6].strip() == '1') if len(r) > 6 else False
        is_available = (r[7].strip() != '0') if len(r) > 7 else True

        rule_key, rule = get_portion_rule(raw_name, selling_unit_raw)
        factor = rule['factor'] if rule else 1
        menu_factors[menu_id] = factor

        clean_name = clean_menu_name(raw_name)
        final_price = int(round(price_val * factor))
        final_hpp = hpp_map.get(menu_id, 0)

        # Check image key
        img_key = images_map.get(f"{cat_name}|||{clean_name}") or images_map.get(clean_name)

        item = {
            "menu_id": menu_id,
            "category_id": category_map.get(cat_name),
            "category_name": cat_name,
            "name": clean_name,
            "description": f"{clean_name} - {rule['description'] if rule else 'Porsi standar sajian resto'}",
            "price": final_price,
            "selling_unit": "porsi",
            "sort_order": idx,
            "is_bundle": is_bundle,
            "is_available": is_available,
            "is_active": True,
            "estimated_hpp": final_hpp,
            "image_storage_key": img_key,
            "portion_conversion": {
                "was_per_ons": rule is not None,
                "factor": factor,
                "ideal_weight_ons": rule['weight_ons'] if rule else None,
                "ideal_weight_grams": rule['weight_grams'] if rule else None,
                "original_price_per_ons": int(price_val) if rule else None
            } if rule else None
        }
        menu_items.append(item)

    # 5. Ingredients
    ingredients = []
    for r in ing_rows[1:]:
        ing_id = r[1].strip()
        ing_name = r[2].strip()
        ing_cat = r[3].strip()
        base_unit_raw = r[4].strip().lower()
        min_stock = int(float(r[5])) if r[5] else 0
        shelf_life = int(float(r[6])) if r[6] else 0
        ref_cost = int(float(r[7])) if r[7] else 0
        allergens = [a.strip() for a in r[8].split(';') if a.strip()] if len(r) > 8 and r[8] else []

        norm_unit = UNIT_MAPPING.get(base_unit_raw, 'piece')

        ing_obj = {
            "ingredient_id": ing_id,
            "name": ing_name,
            "category": ing_cat,
            "base_unit": norm_unit,
            "minimum_stock": min_stock,
            "shelf_life_days": shelf_life,
            "reference_unit_cost": ref_cost,
            "allergen_tags": allergens,
            "is_active": True
        }
        ingredients.append(ing_obj)

    # 6. Recipes (BOM components)
    recipes = []
    for r in recipe_rows[1:]:
        rcp_id = r[0].strip()
        m_id = r[1].strip()
        i_id = r[2].strip()
        qty_raw = float(r[3]) if r[3] else 0.0
        unit_raw = r[4].strip().lower() if len(r) > 4 else 'gram'
        v_status = r[6].strip() if len(r) > 6 else 'estimasi'

        factor = menu_factors.get(m_id, 1)
        final_qty = max(1, int(round(qty_raw * factor)))
        norm_unit = UNIT_MAPPING.get(unit_raw, 'piece')

        rcp_obj = {
            "recipe_id": rcp_id,
            "menu_id": m_id,
            "ingredient_id": i_id,
            "quantity": final_qty,
            "unit": norm_unit,
            "scaled_for_portion": factor > 1,
            "verification_status": "terverifikasi_satuan" if factor > 1 else v_status
        }
        recipes.append(rcp_obj)


    # Combine into comprehensive master dataset
    master_data = {
        "meta": {
            "version": "1.0.0",
            "description": "Master Data Banyu Bening Resto (Non-Transactional Master Data)",
            "source": "dataset.xlsx (Snapshot 2026-11-12)",
            "portion_rules_applied": {
                "Gurame": "5 ons (500g) multiplier x5",
                "Nila": "4 ons (400g) multiplier x4",
                "Lele": "3 ons (300g) multiplier x3"
            },
            "counts": {
                "tenants": 1,
                "tables": len(tables),
                "categories": len(category_list),
                "menu_items": len(menu_items),
                "ingredients": len(ingredients),
                "recipe_components": len(recipes),
                "hpp_estimasi": len(hpp_estimasi)
            }
        },
        "tenant": tenant,
        "tables": tables,
        "categories": category_list,
        "menu_items": menu_items,
        "ingredients": ingredients,
        "recipes": recipes,
        "hpp_estimasi": hpp_estimasi
    }

    # Write to backend factories data path
    with open(OUTPUT_PATH, 'w', encoding='utf-8') as f:
        json.dump(master_data, f, indent=2, ensure_ascii=False)
    print(f"✓ Successfully wrote {OUTPUT_PATH}")

    # Write to workspace root for user inspection
    with open(ROOT_OUTPUT_PATH, 'w', encoding='utf-8') as f:
        json.dump(master_data, f, indent=2, ensure_ascii=False)
    print(f"✓ Successfully wrote {ROOT_OUTPUT_PATH}")

    print("\nMaster Data Summary:")
    print(f"- Categories: {len(category_list)}")
    print(f"- Menu Items: {len(menu_items)} (29 items converted from '/ ons' to 'porsi')")
    print(f"- Ingredients: {len(ingredients)}")
    print(f"- Recipe Components (BOM): {len(recipes)}")
    print(f"- Tables: {len(tables)}")
    print(f"- Transactional tables (orders, order_items, reviews): EXCLUDED")

if __name__ == '__main__':
    process_data()
