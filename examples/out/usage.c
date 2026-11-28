#include "regs.h"
#include <assert.h>

int _check(void)
{
    uint32_t r = 0;
    r = uart_ctrl_set_baud_div(r, 16);
    r = uart_ctrl_set_mode(r, UART_CTRL_MODE_LOOPBACK);
    assert(uart_ctrl_get_baud_div(r) == 16);
    assert(uart_ctrl_get_mode(r) == UART_CTRL_MODE_LOOPBACK);
    assert(uart_ctrl_get_stop(r) == 0);
    return (int)(UART_CTRL_BASE + r);
}
