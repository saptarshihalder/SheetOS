// Single-hart QEMU TCG dispatch counter. A callback precedes execution, so a
// faulting instruction counts once. This is not a hardware instret counter.
#include <qemu-plugin.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

QEMU_PLUGIN_EXPORT int qemu_plugin_version = QEMU_PLUGIN_VERSION;
static uint64_t shell, tick, frame_ret, total, kernel, ticks;
static bool prompted;
static FILE *logfile;

static void sample(const char *stage)
{
    fprintf(logfile, "%s,%" PRIu64 ",%" PRIu64 ",%" PRIu64 "\n",
            stage, total, kernel, ticks);
    fflush(logfile);
}

static void count(unsigned cpu, void *data)
{
    (void)cpu;
    uintptr_t pc = (uintptr_t)data;
    total++;
    kernel += pc >= 0x80000000;
    if (pc == shell && !prompted) {
        prompted = true;
        sample("shell");
    }
    if (pc == tick) ticks++;
    if (pc == frame_ret) sample("frame");
}

static void translate(qemu_plugin_id_t id, struct qemu_plugin_tb *tb)
{
    (void)id;
    for (size_t i = 0; i < qemu_plugin_tb_n_insns(tb); i++) {
        struct qemu_plugin_insn *insn = qemu_plugin_tb_get_insn(tb, i);
        uintptr_t pc = qemu_plugin_insn_vaddr(insn);
        qemu_plugin_register_vcpu_insn_exec_cb(insn, count, QEMU_PLUGIN_CB_NO_REGS,
                                               (void *)pc);
    }
}

QEMU_PLUGIN_EXPORT int qemu_plugin_install(qemu_plugin_id_t id, const qemu_info_t *info,
                                           int argc, char **argv)
{
    if (argc != 4 || !info->system_emulation || info->system.smp_vcpus != 1 ||
        strcmp(info->target_name, "riscv64") || sizeof(uintptr_t) < 8)
        return -1;
    if (strncmp(argv[0], "pc=", 3) || strncmp(argv[1], "pc=", 3) ||
        strncmp(argv[2], "pc=", 3) || strncmp(argv[3], "log=", 4))
        return -1;
    shell = strtoull(argv[0] + 3, NULL, 0);
    tick = strtoull(argv[1] + 3, NULL, 0);
    frame_ret = strtoull(argv[2] + 3, NULL, 0);
    logfile = fopen(argv[3] + 4, "w");
    if (!logfile) return -1;
    qemu_plugin_register_vcpu_tb_trans_cb(id, translate);
    return 0;
}
