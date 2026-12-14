# server/ 에서 `python -m unittest` 만 써도 시험이 발견되도록, 시험 공용 도구(support.py)의 폴더를 경로에 더한다.
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
