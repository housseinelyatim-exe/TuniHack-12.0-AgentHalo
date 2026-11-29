"""Text cleaning shared by training, evaluation and (later) the brain's Gate 1.
Must stay identical to clean() in spml.ipynb and brain/detector.py: the model only ever sees text cleaned this way."""
import re
import unicodedata

INVISIBLE = re.compile("[​-‏⁠-⁤﻿\U000e0000-\U000e007f]")


def clean(s: str) -> str:
    s = INVISIBLE.sub("", unicodedata.normalize("NFKC", s))
    return re.sub(r"\s+", " ", s).strip()
