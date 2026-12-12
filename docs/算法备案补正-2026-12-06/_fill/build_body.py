# -*- coding: utf-8 -*-
"""把 ch1.md / ch2_6.md（ANCHOR 标记格式）转换为 fill_report.py 所需的
body.md（===S|H1/H2/H3|标题=== 线性大纲 + 其下正文段）。

两套机制：
1) 映射表 *_MAP：把源文件的 ===ANCHOR:xxx=== / ===ANCHOR2:xxx=== 标记行
   映射为目标 (级别, 标题)；值为 None 表示该占位标记不输出标题
   （其真正标题由正文中的提升行承载）。
2) 提升表 PROMOTE：正文里那些"独立成行的子标题"（如 图像类输入数据、
   DeepSeek 大语言模型…）提升为指定级别的标题，不再作正文。
模板固定章节编号在此硬写进标题（二、服务情况 / 三、风险研判 / 四、风险防控情况），
因模板这几章的编号原依赖 list 自动编号，重建后不再保留 list 设置。
脚本用 Write 工具落盘为 UTF-8 .py，中文安全（不经 shell heredoc）。
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CH1 = os.path.join(HERE, "ch1.md")
CH26 = os.path.join(HERE, "ch2_6.md")
OUT = os.path.join(HERE, "body.md")

CH1_MAP = {
    "ANCHOR:（一）算法流程": ("H2", "（一）算法流程"),
    "ANCHOR:（二）算法数据": ("H2", "（二）算法数据"),
    "ANCHOR2:【名称】**类输入数据": None,
    "ANCHOR2:【名称】**类输出数据": None,
    "ANCHOR2:【名称】**类训练数据": None,
    "ANCHOR2:【等】数据": None,
    "ANCHOR:（三）算法模型": ("H2", "（三）算法模型"),
    "ANCHOR:（四）干预策略": ("H2", "（四）干预策略"),
    "ANCHOR:（五）结果标识": ("H2", "（五）结果标识"),
    "ANCHOR2:1.【名称】隐式标识": None,
    "ANCHOR2:2.【名称】显式标识": None,
}

CH2_6_MAP = {
    "ANCHOR:服务情况": ("H1", "二、服务情况"),
    "ANCHOR2:【名称】服务": None,
    "ANCHOR2:服务简介": ("H3", "服务简介"),
    "ANCHOR2:算法在服务中应用情况": ("H3", "算法在服务中应用情况"),
    "ANCHOR:风险研判": ("H1", "三、风险研判"),
    "ANCHOR2:（一）算法滥用": ("H2", "（一）算法滥用"),
    "ANCHOR2:（二）算法漏洞": ("H2", "（二）算法漏洞"),
    "ANCHOR2:（三）算法恶意利用": ("H2", "（三）算法恶意利用"),
    "ANCHOR2:（四）违法和不良信息生成、存储、传播扩散风险": ("H2", "（四）违法和不良信息生成、存储、传播扩散风险"),
    "ANCHOR2:（五）数据和用户信息泄露风险": ("H2", "（五）数据和用户信息泄露风险"),
    "ANCHOR2:（六）其他违法违规风险": ("H2", "（六）其他违法违规风险"),
    "ANCHOR:风险防控情况": ("H1", "四、风险防控情况"),
    "ANCHOR2:算法安全专职机构": ("H2", "算法安全专职机构"),
    "ANCHOR2:算法安全管理制度建设": ("H2", "算法安全管理制度建设"),
    "ANCHOR2:用户权益保护": ("H2", "用户权益保护"),
    "ANCHOR2:用户知情权": ("H3", "用户知情权"),
    "ANCHOR2:用户个人信息保护": ("H3", "用户个人信息保护"),
    "ANCHOR2:其他权益保护": ("H3", "其他权益保护"),
    "ANCHOR2:内容生态治理": ("H2", "内容生态治理"),
    "ANCHOR2:防范和抵制违法违规不良信息": ("H3", "防范和抵制违法违规不良信息"),
    "ANCHOR:模型安全保障": ("H2", "模型安全保障"),
    "ANCHOR2:模型安全保障机制": ("H3", "模型安全保障机制"),
    "ANCHOR:数据安全防护": ("H2", "数据安全防护"),
    "ANCHOR2:数据安全防护措施": ("H3", "数据安全防护措施"),
    "ANCHOR:五、安全评估结论": ("H1", "五、安全评估结论"),
    "ANCHOR:六、其他应当说明的相关情况": ("H1", "六、其他应当说明的相关情况"),
}

PROMOTE = {
    "图像类输入数据": "H3",
    "文本类输入数据": "H3",
    "文本类输出数据": "H3",
    "训练数据": "H3",
    "日志数据": "H3",
    "DeepSeek 大语言模型（第三方模型，API 调用）": "H3",
    "Qwen-VL 视觉模型（第三方模型，经阿里云百炼平台 API 调用）": "H3",
    "本地食物营养成分规则引擎（基于规则与人工定义方法，非机器学习模型）": "H3",
    "领域封闭强制重写（输入侧预处理）": "H3",
    "输入分离与规模约束（输入侧预处理）": "H3",
    "结构化输出与数值归一化（输出侧后处理）": "H3",
    "输出安全校验与禁用表述拦截（输出侧后处理）": "H3",
    "内容审核（输入输出双向审核）": "H3",
    "1. 文本类输出数据的隐式标识（溯源标识）": "H3",
    "2. 文本类输出数据的显式标识": "H3",
    "自律蜜蜂饮食记录与营养参考服务": "H2",
}


def convert(path, amap, out, unmapped, promoted, prefix_h1=None):
    if prefix_h1:
        out.append("===S|H1|%s===" % prefix_h1)
    with open(path, encoding="utf-8") as f:
        txt = f.read()
    for raw in txt.split("\n"):
        line = raw.rstrip()
        s = line.strip()
        if s == "===END===":
            break
        if s.startswith("===") and s.endswith("===") and "ANCHOR" in s:
            key = s[3:-3].strip()
            if key not in amap:
                unmapped.append(key)
                out.append("### 未映射标记，请检查: " + key)
                continue
            tgt = amap[key]
            if tgt is None:
                continue
            style, title = tgt
            out.append("===S|%s|%s===" % (style, title))
            continue
        if not s:
            out.append("")
            continue
        if s in PROMOTE:
            out.append("===S|%s|%s===" % (PROMOTE[s], s))
            promoted.append(s)
            continue
        out.append(line)


def main():
    out = []
    unmapped = []
    promoted = []
    convert(CH1, CH1_MAP, out, unmapped, promoted, prefix_h1="一、算法情况")
    convert(CH26, CH2_6_MAP, out, unmapped, promoted)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(out).rstrip("\n") + "\n")

    h1 = sum(1 for x in out if x.startswith("===S|H1|"))
    h2 = sum(1 for x in out if x.startswith("===S|H2|"))
    h3 = sum(1 for x in out if x.startswith("===S|H3|"))
    bodyn = sum(1 for x in out if x and not x.startswith("===S|") and not x.startswith("###"))
    print("写出 body.md：H1=%d H2=%d H3=%d 正文行=%d" % (h1, h2, h3, bodyn))
    print("提升为标题的正文行数：%d / %d" % (len(promoted), len(PROMOTE)))
    missing = set(PROMOTE) - set(promoted)
    if missing:
        print("  [警告] 提升表未在正文命中的行：", sorted(missing))
    if unmapped:
        print("  [警告] 未映射的源标记：", unmapped)
    else:
        print("全部源标记均已映射。")


if __name__ == "__main__":
    main()
