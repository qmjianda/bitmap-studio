/* ------------------------------------------------------------------
 * 由 bitmap-studio 导出的 JSON 生成，请勿手改。
 * 来源: 2026-11-28T12:20:55.419Z  schema: v3
 *
 * 这里只提供 POS/MSK 宏与访问函数，不生成位域结构体：C 的位域布局
 * 依赖编译器与字节序，换个 toolchain 就不能用了，寄存器映射必须可预测。
 * ------------------------------------------------------------------ */
#ifndef REGS_H
#define REGS_H

#include <stdint.h>

/* UART_CTRL — 串口控制寄存器：使能、工作模式、校验、停止位、波特率分频。 */
#define UART_CTRL_BASE  0x40011000u
#define UART_CTRL_BITS  32u
#define UART_CTRL_ENABLE_POS   0u
#define UART_CTRL_ENABLE_MSK   (0x00000001u)
/* read/write, reset 0x1u, 模块使能 */

#define UART_CTRL_MODE_POS   1u
#define UART_CTRL_MODE_MSK   (0x0000000Eu)
#define UART_CTRL_MODE_WIDTH 3u
/* read/write, reset 0x0u, 工作模式 */
typedef enum {
    UART_CTRL_MODE_IDLE = 0,
    UART_CTRL_MODE_TX_ONLY = 1,
    UART_CTRL_MODE_RX_ONLY = 2,
    UART_CTRL_MODE_LOOPBACK = 3,
} UART_CTRL_MODE_t;

#define UART_CTRL_PARITY_POS   4u
#define UART_CTRL_PARITY_MSK   (0x00000010u)
/* read/write, reset 0x0u, 校验使能 */

#define UART_CTRL_STOP_POS   5u
#define UART_CTRL_STOP_MSK   (0x00000060u)
#define UART_CTRL_STOP_WIDTH 2u
/* read/write, reset 0x1u, 停止位长度：0=1bit，1=2bit */

/* reserved: bits 15:7 */
#define UART_CTRL_BAUD_DIV_POS   16u
#define UART_CTRL_BAUD_DIV_MSK   (0xFFFF0000u)
#define UART_CTRL_BAUD_DIV_WIDTH 16u
/* read/write, reset 0x0010u, 波特率分频系数 */

typedef uint32_t uart_ctrl_t;
/* 宽度自检：寄存器占 32 位 */
typedef char UART_CTRL_size_check[(sizeof(uart_ctrl_t) * 8 >= 32) ? 1 : -1];

static inline uint32_t uart_ctrl_get_enable(uint32_t r)
{
    return (uint32_t)((r & UART_CTRL_ENABLE_MSK) >> UART_CTRL_ENABLE_POS);
}
static inline uint32_t uart_ctrl_set_enable(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~UART_CTRL_ENABLE_MSK) | ((v << UART_CTRL_ENABLE_POS) & UART_CTRL_ENABLE_MSK));
}

static inline uint32_t uart_ctrl_get_mode(uint32_t r)
{
    return (uint32_t)((r & UART_CTRL_MODE_MSK) >> UART_CTRL_MODE_POS);
}
static inline uint32_t uart_ctrl_set_mode(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~UART_CTRL_MODE_MSK) | ((v << UART_CTRL_MODE_POS) & UART_CTRL_MODE_MSK));
}

static inline uint32_t uart_ctrl_get_parity(uint32_t r)
{
    return (uint32_t)((r & UART_CTRL_PARITY_MSK) >> UART_CTRL_PARITY_POS);
}
static inline uint32_t uart_ctrl_set_parity(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~UART_CTRL_PARITY_MSK) | ((v << UART_CTRL_PARITY_POS) & UART_CTRL_PARITY_MSK));
}

static inline uint32_t uart_ctrl_get_stop(uint32_t r)
{
    return (uint32_t)((r & UART_CTRL_STOP_MSK) >> UART_CTRL_STOP_POS);
}
static inline uint32_t uart_ctrl_set_stop(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~UART_CTRL_STOP_MSK) | ((v << UART_CTRL_STOP_POS) & UART_CTRL_STOP_MSK));
}

static inline uint32_t uart_ctrl_get_baud_div(uint32_t r)
{
    return (uint32_t)((r & UART_CTRL_BAUD_DIV_MSK) >> UART_CTRL_BAUD_DIV_POS);
}
static inline uint32_t uart_ctrl_set_baud_div(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~UART_CTRL_BAUD_DIV_MSK) | ((v << UART_CTRL_BAUD_DIV_POS) & UART_CTRL_BAUD_DIV_MSK));
}

/* GPIO_CFG — GPIO 配置寄存器：4 路引脚模式 + 输出掩码。 */
#define GPIO_CFG_BASE  0x40020000u
#define GPIO_CFG_BITS  32u
#define GPIO_CFG_PIN0_MODE_POS   0u
#define GPIO_CFG_PIN0_MODE_MSK   (0x00000003u)
#define GPIO_CFG_PIN0_MODE_WIDTH 2u
/* read/write, reset 0x0u, 引脚 0 模式 */
typedef enum {
    GPIO_CFG_PIN0_MODE_INPUT = 0,
    GPIO_CFG_PIN0_MODE_OUTPUT = 1,
    GPIO_CFG_PIN0_MODE_AF = 2,
    GPIO_CFG_PIN0_MODE_ANALOG = 3,
} GPIO_CFG_PIN0_MODE_t;

#define GPIO_CFG_PIN1_MODE_POS   2u
#define GPIO_CFG_PIN1_MODE_MSK   (0x0000000Cu)
#define GPIO_CFG_PIN1_MODE_WIDTH 2u
/* read/write, reset 0x1u, 引脚 1 模式 */
typedef enum {
    GPIO_CFG_PIN1_MODE_INPUT = 0,
    GPIO_CFG_PIN1_MODE_OUTPUT = 1,
    GPIO_CFG_PIN1_MODE_AF = 2,
    GPIO_CFG_PIN1_MODE_ANALOG = 3,
} GPIO_CFG_PIN1_MODE_t;

#define GPIO_CFG_PIN2_MODE_POS   4u
#define GPIO_CFG_PIN2_MODE_MSK   (0x00000030u)
#define GPIO_CFG_PIN2_MODE_WIDTH 2u
/* read/write, reset 0x1u, 引脚 2 模式 */
typedef enum {
    GPIO_CFG_PIN2_MODE_INPUT = 0,
    GPIO_CFG_PIN2_MODE_OUTPUT = 1,
    GPIO_CFG_PIN2_MODE_AF = 2,
    GPIO_CFG_PIN2_MODE_ANALOG = 3,
} GPIO_CFG_PIN2_MODE_t;

#define GPIO_CFG_PIN3_MODE_POS   6u
#define GPIO_CFG_PIN3_MODE_MSK   (0x000000C0u)
#define GPIO_CFG_PIN3_MODE_WIDTH 2u
/* read/write, reset 0x0u, 引脚 3 模式 */
typedef enum {
    GPIO_CFG_PIN3_MODE_INPUT = 0,
    GPIO_CFG_PIN3_MODE_OUTPUT = 1,
    GPIO_CFG_PIN3_MODE_AF = 2,
    GPIO_CFG_PIN3_MODE_ANALOG = 3,
} GPIO_CFG_PIN3_MODE_t;

/* reserved: bits 15:8 */
#define GPIO_CFG_PIN_MASK_POS   16u
#define GPIO_CFG_PIN_MASK_MSK   (0xFFFF0000u)
#define GPIO_CFG_PIN_MASK_WIDTH 16u
/* read/write, reset 0xFFFFu, 输出引脚掩码 */

typedef uint32_t gpio_cfg_t;
/* 宽度自检：寄存器占 32 位 */
typedef char GPIO_CFG_size_check[(sizeof(gpio_cfg_t) * 8 >= 32) ? 1 : -1];

static inline uint32_t gpio_cfg_get_pin0_mode(uint32_t r)
{
    return (uint32_t)((r & GPIO_CFG_PIN0_MODE_MSK) >> GPIO_CFG_PIN0_MODE_POS);
}
static inline uint32_t gpio_cfg_set_pin0_mode(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~GPIO_CFG_PIN0_MODE_MSK) | ((v << GPIO_CFG_PIN0_MODE_POS) & GPIO_CFG_PIN0_MODE_MSK));
}

static inline uint32_t gpio_cfg_get_pin1_mode(uint32_t r)
{
    return (uint32_t)((r & GPIO_CFG_PIN1_MODE_MSK) >> GPIO_CFG_PIN1_MODE_POS);
}
static inline uint32_t gpio_cfg_set_pin1_mode(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~GPIO_CFG_PIN1_MODE_MSK) | ((v << GPIO_CFG_PIN1_MODE_POS) & GPIO_CFG_PIN1_MODE_MSK));
}

static inline uint32_t gpio_cfg_get_pin2_mode(uint32_t r)
{
    return (uint32_t)((r & GPIO_CFG_PIN2_MODE_MSK) >> GPIO_CFG_PIN2_MODE_POS);
}
static inline uint32_t gpio_cfg_set_pin2_mode(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~GPIO_CFG_PIN2_MODE_MSK) | ((v << GPIO_CFG_PIN2_MODE_POS) & GPIO_CFG_PIN2_MODE_MSK));
}

static inline uint32_t gpio_cfg_get_pin3_mode(uint32_t r)
{
    return (uint32_t)((r & GPIO_CFG_PIN3_MODE_MSK) >> GPIO_CFG_PIN3_MODE_POS);
}
static inline uint32_t gpio_cfg_set_pin3_mode(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~GPIO_CFG_PIN3_MODE_MSK) | ((v << GPIO_CFG_PIN3_MODE_POS) & GPIO_CFG_PIN3_MODE_MSK));
}

static inline uint32_t gpio_cfg_get_pin_mask(uint32_t r)
{
    return (uint32_t)((r & GPIO_CFG_PIN_MASK_MSK) >> GPIO_CFG_PIN_MASK_POS);
}
static inline uint32_t gpio_cfg_set_pin_mask(uint32_t r, uint32_t v)
{
    return (uint32_t)((r & ~GPIO_CFG_PIN_MASK_MSK) | ((v << GPIO_CFG_PIN_MASK_POS) & GPIO_CFG_PIN_MASK_MSK));
}

#endif /* REGS_H */
