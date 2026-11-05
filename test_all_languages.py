import translators as ts

pool = ts.translators_pool
print(f"Total engines in pool: {len(pool)}\n")

for name in pool:
    # 1. Try en -> pl
    res_pl = None
    err_pl = None
    try:
        res_pl = ts.translate_text("Hello world", translator=name, from_language="en", to_language="pl", timeout=3)
    except Exception as e:
        err_pl = str(e).split("\n")[0][:70]

    # 2. Try en -> es or en -> zh if pl failed
    res_other = None
    err_other = None
    if not res_pl:
        for to_lang in ["es", "zh", "fr"]:
            try:
                res_other = ts.translate_text("Hello world", translator=name, from_language="en", to_language=to_lang, timeout=3)
                if res_other:
                    break
            except Exception as e:
                err_other = str(e).split("\n")[0][:70]

    if res_pl:
        print(f"[OK-PL] {name}: '{res_pl}'")
    elif res_other:
        print(f"[OK-OTHER] {name}: '{res_other}' (nie obsługuje PL)")
    else:
        print(f"[FAIL] {name}: {err_pl or err_other}")
